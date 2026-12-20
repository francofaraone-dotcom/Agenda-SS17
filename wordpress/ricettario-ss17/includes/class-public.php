<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Portale clienti tramite shortcode:
 *   [ricettario_menu id="3"]               menu con piatti, allergeni, valori nutrizionali e filtro allergie
 *   [ricettario_piatti portata="primo"]    tutti i piatti visibili (facoltativo: portata)
 *   [ricettario_allergeni menu="3"]        tabella allergeni (libro ingredienti) di un menu o di tutti i piatti
 */
class RSS17_Public
{
    public static function init()
    {
        add_shortcode('ricettario_menu', [__CLASS__, 'sc_menu']);
        add_shortcode('ricettario_piatti', [__CLASS__, 'sc_dishes']);
        add_shortcode('ricettario_allergeni', [__CLASS__, 'sc_matrix']);
        add_action('wp_enqueue_scripts', function () {
            wp_register_style('rss17-public', RSS17_URL . 'assets/public.css', [], RSS17_VERSION);
            wp_register_script('rss17-public', RSS17_URL . 'assets/public.js', [], RSS17_VERSION, true);
        });
    }

    private static function enqueue()
    {
        wp_enqueue_style('rss17-public');
        wp_enqueue_script('rss17-public');
    }

    private static function money($v)
    {
        return esc_html(rss17_settings()['currency'] . ' ' . number_format_i18n((float) $v, 2));
    }

    private static function filter_box()
    {
        $h = '<details class="rss17-filter"><summary>Hai allergie o intolleranze? Filtra i piatti</summary><div class="rss17-chips">';
        foreach (rss17_allergens() as $k => $l) {
            $h .= '<label><input type="checkbox" value="' . esc_attr($k) . '"> Senza ' . esc_html(mb_strtolower($l)) . '</label>';
        }
        $h .= '<label><input type="checkbox" value="@vegetarian"> Vegetariano</label><label><input type="checkbox" value="@vegan"> Vegano</label>';
        return $h . '</div><p class="rss17-note">Per allergie gravi chiedi sempre conferma al personale: in cucina possono essere presenti tracce.</p></details>';
    }

    private static function dish_html($d)
    {
        $labels = rss17_allergens();
        $data = implode(' ', $d['allergens']) . ($d['vegetarian'] ? ' @vegetarian' : '') . ($d['vegan'] ? ' @vegan' : '');
        $h = '<article class="rss17-dish" data-tags="' . esc_attr($data) . '">';
        if ($d['photo']) {
            $h .= '<img src="' . esc_url($d['photo']) . '" alt="' . esc_attr($d['name']) . '" loading="lazy">';
        }
        $h .= '<div class="rss17-dish-body"><div class="rss17-dish-head"><h4>' . esc_html($d['name']) . '</h4>';
        if ($d['price'] > 0) {
            $h .= '<span class="rss17-price">' . self::money($d['price']) . '</span>';
        }
        $h .= '</div>';
        if ($d['description']) {
            $h .= '<p>' . esc_html($d['description']) . '</p>';
        }
        $h .= '<div class="rss17-tags">';
        foreach ($d['allergens'] as $a) {
            $h .= '<span class="rss17-al">' . esc_html($labels[$a] ?? $a) . '</span>';
        }
        foreach ($d['traces'] as $a) {
            $h .= '<span class="rss17-tr">Può contenere tracce di ' . esc_html(mb_strtolower($labels[$a] ?? $a)) . '</span>';
        }
        if ($d['vegan']) {
            $h .= '<span class="rss17-veg">Vegano</span>';
        } elseif ($d['vegetarian']) {
            $h .= '<span class="rss17-veg">Vegetariano</span>';
        }
        $h .= '</div><details class="rss17-more"><summary>Ingredienti e valori nutrizionali</summary>';
        if ($d['ingredients']) {
            $h .= '<p><b>Ingredienti:</b> ' . esc_html($d['ingredients']) . '</p>';
        }
        $h .= self::nutrition_table($d['per100'], $d['per_portion'], $d['portion_weight']);
        return $h . '</details></div></article>';
    }

    public static function nutrition_table($per100, $perPortion, $portionWeight)
    {
        $h = '<table class="rss17-nutri"><thead><tr><th>Valori medi</th><th>per 100 g</th><th>per porzione (' . esc_html(round($portionWeight)) . ' g)</th></tr></thead><tbody>';
        $h .= '<tr><td>Energia</td><td>' . esc_html($per100['kj'] . ' kJ / ' . round($per100['kcal']) . ' kcal') . '</td><td>' . esc_html($perPortion['kj'] . ' kJ / ' . round($perPortion['kcal']) . ' kcal') . '</td></tr>';
        foreach (rss17_nutrients() as $k => $n) {
            if ($k === 'kcal') {
                continue;
            }
            $sub = strpos($n[0], 'di cui') === 0 ? ' class="rss17-sub"' : '';
            $h .= "<tr$sub><td>" . esc_html($n[0]) . '</td><td>' . esc_html(number_format_i18n($per100[$k], 1) . ' g') . '</td><td>' . esc_html(number_format_i18n($perPortion[$k], 1) . ' g') . '</td></tr>';
        }
        return $h . '</tbody></table>';
    }

    private static function by_course($dishes)
    {
        $h = '';
        foreach (rss17_courses() as $k => $label) {
            $ds = array_filter($dishes, function ($d) use ($k) {
                return $d['course'] === $k;
            });
            if ($ds) {
                $h .= '<h3 class="rss17-course">' . esc_html($label) . '</h3>' . implode('', array_map([__CLASS__, 'dish_html'], $ds));
            }
        }
        return $h;
    }

    public static function sc_menu($atts)
    {
        $a = shortcode_atts(['id' => 0, 'filtro' => 'si'], $atts);
        $m = RSS17_DB::menu((int) $a['id']);
        if (!$m || !$m['visible']) {
            return '';
        }
        self::enqueue();
        $dishes = array_values(array_filter(array_map(['RSS17_REST', 'public_dish'], $m['recipes'])));
        $h = '<section class="rss17-portal"><header class="rss17-menu-head"><h2>' . esc_html($m['name']) . '</h2>';
        if ($m['price'] > 0) {
            $h .= '<div class="rss17-price big">' . self::money($m['price']) . ' a persona' . ($m['child_price'] > 0 ? ' · bambini ' . self::money($m['child_price']) : '') . '</div>';
        }
        if ($m['description']) {
            $h .= '<p>' . esc_html($m['description']) . '</p>';
        }
        $h .= '</header>' . ($a['filtro'] !== 'no' ? self::filter_box() : '') . self::by_course($dishes);
        return $h . '<p class="rss17-empty" hidden>Nessun piatto compatibile con i filtri scelti: chiedi al personale, possiamo preparare un\'alternativa.</p></section>';
    }

    public static function sc_dishes($atts)
    {
        $a = shortcode_atts(['portata' => '', 'filtro' => 'si'], $atts);
        $req = new WP_REST_Request('GET');
        $req->set_param('course', $a['portata']);
        self::enqueue();
        $dishes = RSS17_REST::public_recipes($req);
        return '<section class="rss17-portal">' . ($a['filtro'] !== 'no' ? self::filter_box() : '') . self::by_course($dishes)
            . '<p class="rss17-empty" hidden>Nessun piatto compatibile con i filtri scelti.</p></section>';
    }

    public static function sc_matrix($atts)
    {
        $a = shortcode_atts(['menu' => 0], $atts);
        $ids = [];
        if ($a['menu']) {
            $m = RSS17_DB::menu((int) $a['menu']);
            $ids = $m ? $m['recipes'] : [];
        } else {
            foreach (RSS17_DB::recipes() as $r) {
                if (!$r['is_base'] && $r['visible']) {
                    $ids[] = $r['id'];
                }
            }
        }
        self::enqueue();
        $labels = rss17_allergens();
        $h = '<div class="rss17-matrix-wrap"><table class="rss17-matrix"><thead><tr><th>Piatto</th>';
        foreach ($labels as $l) {
            $h .= '<th><span>' . esc_html($l) . '</span></th>';
        }
        $h .= '</tr></thead><tbody>';
        foreach (RSS17_Calc::matrix($ids) as $r) {
            $h .= '<tr><td>' . esc_html($r['name']) . '</td>';
            foreach (array_keys($labels) as $k) {
                $h .= '<td>' . (in_array($k, $r['allergens'], true) ? '●' : (in_array($k, $r['traces'], true) ? '○' : '')) . '</td>';
            }
            $h .= '</tr>';
        }
        return $h . '</tbody></table><p class="rss17-note">● contiene · ○ può contenere tracce. Informazioni ai sensi del Reg. UE 1169/2011: per dettagli rivolgersi al personale.</p></div>';
    }
}
