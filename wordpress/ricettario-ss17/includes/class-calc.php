<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Motore di calcolo: food cost, allergeni, valori nutrizionali, lista ingredienti per l'etichetta.
 * Le ricette possono contenere semilavorati (altre ricette) a più livelli; i cicli vengono ignorati.
 */
class RSS17_Calc
{
    private static $ing = null;
    private static $cache = [];

    public static function reset()
    {
        self::$ing = null;
        self::$cache = [];
    }

    private static function ingredients()
    {
        if (self::$ing === null) {
            self::$ing = [];
            foreach (RSS17_DB::ingredients() as $i) {
                self::$ing[$i['id']] = $i;
            }
        }
        return self::$ing;
    }

    /** Grammi (o ml ≈ g) corrispondenti a un'unità d'acquisto dell'ingrediente. */
    public static function grams_per_unit($i)
    {
        if ($i['unit'] === 'pz') {
            return max(0.0001, (float) $i['piece_weight']);
        }
        return 1000.0; // kg e litri
    }

    /**
     * Grammi NETTI di una riga di ricetta. Per i pezzi (es. uova) il peso del pezzo è lordo,
     * quindi si applica la resa: 1 uovo da 55 g con resa 88% = 48,4 g netti.
     */
    public static function net_grams($i, $qty, $unit)
    {
        if ($unit === 'pz') {
            return $qty * self::grams_per_unit($i) * max(1, (float) $i['yield_pct']) / 100;
        }
        return $qty;
    }

    /** Costo per grammo NETTO (tiene conto della resa / scarto di pulizia). */
    public static function cost_per_gram($i)
    {
        $grams = max(0.0001, (float) $i['package_qty']) * self::grams_per_unit($i);
        $yield = max(1, (float) $i['yield_pct']) / 100;
        return ((float) $i['package_price'] / $grams) / $yield;
    }

    /**
     * Calcola tutto per una ricetta.
     * @param int   $id
     * @param array $stack  id già in elaborazione (protezione dai cicli)
     */
    public static function recipe($id, $stack = [])
    {
        if (isset(self::$cache[$id])) {
            return self::$cache[$id];
        }
        $r = RSS17_DB::recipe($id);
        if (!$r || in_array($id, $stack, true)) {
            return null;
        }
        $stack[] = $id;
        $ings = self::ingredients();
        $nkeys = array_keys(rss17_nutrients());
        $tot = array_fill_keys($nkeys, 0.0);
        $cost = 0.0;
        $raw = 0.0;
        $allergens = $r['extra_allergens'];
        $traces = [];
        $vegan = true;
        $veg = true;
        $missing_price = [];
        $lines = [];
        $label = []; // [peso, testo]

        foreach ($r['items'] as $it) {
            if ($it['ingredient_id']) {
                $i = $ings[$it['ingredient_id']] ?? null;
                if (!$i) {
                    continue;
                }
                $g = self::net_grams($i, $it['qty'], $it['unit']);
                $c = $g * self::cost_per_gram($i);
                if ((float) $i['package_price'] <= 0) {
                    $missing_price[] = $i['name'];
                }
                foreach ($nkeys as $k) {
                    $tot[$k] += $g * (float) $i[$k] / 100;
                }
                $allergens = array_merge($allergens, $i['allergens']);
                $traces = array_merge($traces, $i['traces']);
                $vegan = $vegan && $i['vegan'];
                $veg = $veg && ($i['vegetarian'] || $i['vegan']);
                $lines[] = [
                    'type' => 'ingredient', 'id' => $i['id'], 'name' => $i['name'], 'qty' => $it['qty'], 'unit' => $it['unit'],
                    'grams' => round($g, 2), 'gross_grams' => round($g / (max(1, $i['yield_pct']) / 100), 2),
                    'cost' => round($c, 4), 'allergens' => $i['allergens'], 'note' => $it['note'],
                ];
                $label[] = [$g, self::label_text($i['label_name'] ?: $i['name'], $i['allergens'])];
            } elseif ($it['subrecipe_id']) {
                $s = self::recipe($it['subrecipe_id'], $stack);
                if (!$s) {
                    continue;
                }
                $g = $it['unit'] === 'porz' ? $it['qty'] * $s['portion_weight'] : $it['qty'];
                $f = $s['final_weight'] > 0 ? $g / $s['final_weight'] : 0;
                $c = $s['cost'] * $f;
                foreach ($nkeys as $k) {
                    $tot[$k] += $s['totals'][$k] * $f;
                }
                $allergens = array_merge($allergens, $s['allergens']);
                $traces = array_merge($traces, $s['traces']);
                $vegan = $vegan && $s['vegan'];
                $veg = $veg && $s['vegetarian'];
                $missing_price = array_merge($missing_price, $s['missing_price']);
                $lines[] = [
                    'type' => 'subrecipe', 'id' => $s['id'], 'name' => $s['name'], 'qty' => $it['qty'], 'unit' => $it['unit'],
                    'grams' => round($g, 2), 'gross_grams' => round($g, 2), 'cost' => round($c, 4),
                    'allergens' => $s['allergens'], 'note' => $it['note'],
                ];
                $label[] = [$g, self::esc_label($s['name']) . ' (' . $s['label_inner'] . ')'];
            } else {
                continue;
            }
            $raw += $g;
            $cost += $c;
        }

        usort($label, function ($a, $b) {
            return $b[0] <=> $a[0];
        });
        $allergens = array_values(array_unique($allergens));
        $traces = array_values(array_diff(array_unique($traces), $allergens));
        $final = $r['final_weight'] > 0 ? $r['final_weight'] : $raw;
        $portions = max(0.01, $r['portions']);
        $per100 = [];
        $perPortion = [];
        foreach ($nkeys as $k) {
            $per100[$k] = $final > 0 ? round($tot[$k] / $final * 100, 2) : 0;
            $perPortion[$k] = round($tot[$k] / $portions, 2);
        }
        $per100['kj'] = round($per100['kcal'] * 4.184);
        $perPortion['kj'] = round($perPortion['kcal'] * 4.184);

        $s = rss17_settings();
        $costPortion = $cost / $portions;
        $net = $r['sale_price'] > 0 ? $r['sale_price'] / (1 + $r['vat'] / 100) : 0;
        $fc = $net > 0 ? $costPortion / $net * 100 : null;
        $target = max(1, (float) $s['target_fc']);
        $labelInner = implode(', ', array_column($label, 1));

        $out = [
            'id' => $r['id'],
            'name' => $r['name'],
            'course' => $r['course'],
            'is_base' => $r['is_base'],
            'portions' => $r['portions'],
            'raw_weight' => round($raw, 2),
            'final_weight' => round($final, 2),
            'weight_loss_pct' => $raw > 0 ? round((1 - $final / $raw) * 100, 1) : 0,
            'portion_weight' => round($final / $portions, 2),
            'cost' => round($cost, 4),
            'cost_portion' => round($costPortion, 4),
            'sale_price' => $r['sale_price'],
            'sale_net' => round($net, 2),
            'food_cost_pct' => $fc === null ? null : round($fc, 1),
            'margin_portion' => $net > 0 ? round($net - $costPortion, 2) : null,
            'suggested_price' => round($costPortion / ($target / 100) * (1 + $r['vat'] / 100), 2),
            'allergens' => $allergens,
            'traces' => $traces,
            'vegan' => $vegan && count($r['items']) > 0,
            'vegetarian' => $veg && count($r['items']) > 0,
            'totals' => $tot,
            'per100' => $per100,
            'per_portion' => $perPortion,
            'label_inner' => $labelInner,
            'label_ingredients' => $labelInner,
            'missing_price' => array_values(array_unique($missing_price)),
            'lines' => $lines,
        ];
        self::$cache[$id] = $out;
        return $out;
    }

    /** Scala una ricetta su un numero diverso di porzioni (porzionamento / ordine di produzione). */
    public static function scale($id, $portions)
    {
        $c = self::recipe($id);
        if (!$c) {
            return null;
        }
        $f = $c['portions'] > 0 ? $portions / $c['portions'] : 1;
        $lines = array_map(function ($l) use ($f) {
            $l['qty'] = round($l['qty'] * $f, 2);
            $l['grams'] = round($l['grams'] * $f, 1);
            $l['gross_grams'] = round($l['gross_grams'] * $f, 1);
            $l['cost'] = round($l['cost'] * $f, 2);
            return $l;
        }, $c['lines']);
        return [
            'id' => $c['id'], 'name' => $c['name'], 'portions' => $portions, 'factor' => round($f, 4),
            'final_weight' => round($c['final_weight'] * $f, 1), 'cost' => round($c['cost'] * $f, 2), 'lines' => $lines,
        ];
    }

    /** Lista della spesa aggregata per più ricette (es. tutti i piatti di un menu × coperti). */
    public static function shopping($requests)
    {
        $need = [];
        $ings = self::ingredients();
        $walk = function ($rid, $factor, $stack) use (&$walk, &$need) {
            $r = RSS17_DB::recipe($rid);
            if (!$r || in_array($rid, $stack, true)) {
                return;
            }
            $stack[] = $rid;
            foreach ($r['items'] as $it) {
                if ($it['ingredient_id']) {
                    $i = self::ingredients()[$it['ingredient_id']] ?? null;
                    if (!$i) {
                        continue;
                    }
                    $g = self::net_grams($i, $it['qty'], $it['unit']);
                    $need[$i['id']] = ($need[$i['id']] ?? 0) + $g * $factor;
                } elseif ($it['subrecipe_id']) {
                    $s = self::recipe($it['subrecipe_id']);
                    if (!$s || $s['final_weight'] <= 0) {
                        continue;
                    }
                    $g = $it['unit'] === 'porz' ? $it['qty'] * $s['portion_weight'] : $it['qty'];
                    $walk($it['subrecipe_id'], $factor * $g / $s['final_weight'], $stack);
                }
            }
        };
        foreach ($requests as $req) {
            $c = self::recipe((int) $req['id']);
            if ($c) {
                $walk($c['id'], (float) $req['portions'] / max(0.01, $c['portions']), []);
            }
        }
        $out = [];
        foreach ($need as $iid => $g) {
            $i = $ings[$iid];
            $gross = $g / (max(1, $i['yield_pct']) / 100);
            $out[] = [
                'id' => $iid, 'name' => $i['name'], 'category' => $i['category'], 'supplier' => $i['supplier'],
                'net_grams' => round($g, 1), 'gross_grams' => round($gross, 1),
                'purchase_qty' => round($gross / self::grams_per_unit($i), 3), 'purchase_unit' => $i['unit'],
                'cost' => round($g * self::cost_per_gram($i), 2),
            ];
        }
        usort($out, function ($a, $b) {
            return strcmp($a['category'] . $a['name'], $b['category'] . $b['name']);
        });
        return $out;
    }

    /** Matrice allergeni di un insieme di ricette (menu tecnico / libro ingredienti). */
    public static function matrix($ids)
    {
        $rows = [];
        foreach ($ids as $id) {
            $c = self::recipe((int) $id);
            if ($c) {
                $rows[] = [
                    'id' => $c['id'], 'name' => $c['name'], 'course' => $c['course'], 'allergens' => $c['allergens'],
                    'traces' => $c['traces'], 'ingredients' => $c['label_ingredients'], 'vegan' => $c['vegan'], 'vegetarian' => $c['vegetarian'],
                ];
            }
        }
        return $rows;
    }

    private static function esc_label($s)
    {
        return trim(wp_strip_all_tags($s));
    }

    /** Evidenzia gli allergeni in MAIUSCOLO nella lista ingredienti, come richiesto dall'art. 21 Reg. UE 1169/2011. */
    private static function label_text($name, $allergens)
    {
        $name = self::esc_label($name);
        if (!$allergens) {
            return $name;
        }
        $words = [
            'glutine' => ['grano', 'frumento', 'orzo', 'segale', 'avena', 'farro', 'kamut', 'glutine'],
            'crostacei' => ['gamberi', 'gamberetti', 'scampi', 'aragosta', 'astice', 'granchio', 'mazzancolle'],
            'uova' => ['uova', 'uovo', 'tuorlo', 'albume'],
            'pesce' => ['pesce', 'orata', 'branzino', 'tonno', 'salmone', 'acciughe', 'alici', 'merluzzo', 'baccalà', 'spigola'],
            'arachidi' => ['arachidi'],
            'soia' => ['soia'],
            'latte' => ['latte', 'lattosio', 'siero di latte'],
            'frutta_guscio' => ['noci', 'mandorle', 'nocciole', 'pistacchi', 'anacardi', 'pinoli', 'pecan'],
            'sedano' => ['sedano'],
            'senape' => ['senape'],
            'sesamo' => ['sesamo'],
            'solfiti' => ['solfiti', 'anidride solforosa'],
            'lupini' => ['lupini'],
            'molluschi' => ['cozze', 'vongole', 'calamari', 'polpo', 'seppie', 'molluschi', 'ostriche'],
        ];
        $hit = false;
        foreach ($allergens as $a) {
            foreach ($words[$a] ?? [] as $w) {
                $n = preg_replace_callback('/\b(' . preg_quote($w, '/') . ')\b/iu', function ($m) {
                    return mb_strtoupper($m[1]);
                }, $name, -1, $count);
                if ($count) {
                    $name = $n;
                    $hit = true;
                }
            }
        }
        if (!$hit) {
            $labels = rss17_allergens();
            $name .= ' (' . mb_strtoupper(implode(', ', array_map(function ($a) use ($labels) {
                return $labels[$a] ?? $a;
            }, $allergens))) . ')';
        }
        return $name;
    }
}
