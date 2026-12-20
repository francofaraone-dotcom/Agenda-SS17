<?php
if (!defined('ABSPATH')) {
    exit;
}

/** Schema MySQL (tabelle con il prefisso di WordPress) e operazioni CRUD. */
class RSS17_DB
{
    public static function t($name)
    {
        global $wpdb;
        return $wpdb->prefix . 'rss17_' . $name;
    }

    public static function activate()
    {
        self::install();
        foreach (['administrator', 'editor'] as $role) {
            $r = get_role($role);
            if ($r) {
                $r->add_cap(RSS17_CAP);
            }
        }
        $s = rss17_settings();
        if (empty($s['api_key'])) {
            $s['api_key'] = wp_generate_password(32, false, false);
            update_option('rss17_settings', $s);
        }
        if (!get_option('rss17_seeded')) {
            self::seed();
            update_option('rss17_seeded', 1);
        }
    }

    public static function install()
    {
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        $c = $wpdb->get_charset_collate();
        $ing = self::t('ingredients');
        $rec = self::t('recipes');
        $ri = self::t('recipe_items');
        $men = self::t('menus');
        $mi = self::t('menu_items');

        dbDelta("CREATE TABLE $ing (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  name varchar(190) NOT NULL,
  label_name varchar(255) NOT NULL DEFAULT '',
  category varchar(60) NOT NULL DEFAULT '',
  supplier varchar(190) NOT NULL DEFAULT '',
  unit varchar(5) NOT NULL DEFAULT 'kg',
  package_qty decimal(12,3) NOT NULL DEFAULT 1,
  package_price decimal(12,4) NOT NULL DEFAULT 0,
  piece_weight decimal(10,2) NOT NULL DEFAULT 0,
  yield_pct decimal(5,2) NOT NULL DEFAULT 100,
  allergens varchar(255) NOT NULL DEFAULT '',
  traces varchar(255) NOT NULL DEFAULT '',
  vegan tinyint(1) NOT NULL DEFAULT 0,
  vegetarian tinyint(1) NOT NULL DEFAULT 0,
  kcal decimal(8,2) NOT NULL DEFAULT 0,
  fat decimal(8,2) NOT NULL DEFAULT 0,
  saturated decimal(8,2) NOT NULL DEFAULT 0,
  carbs decimal(8,2) NOT NULL DEFAULT 0,
  sugars decimal(8,2) NOT NULL DEFAULT 0,
  fiber decimal(8,2) NOT NULL DEFAULT 0,
  protein decimal(8,2) NOT NULL DEFAULT 0,
  salt decimal(8,3) NOT NULL DEFAULT 0,
  notes text NULL,
  updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY  (id),
  KEY name (name)
) $c;");

        dbDelta("CREATE TABLE $rec (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  name varchar(190) NOT NULL,
  course varchar(30) NOT NULL DEFAULT 'primo',
  is_base tinyint(1) NOT NULL DEFAULT 0,
  portions decimal(8,2) NOT NULL DEFAULT 1,
  final_weight decimal(12,2) NOT NULL DEFAULT 0,
  sale_price decimal(10,2) NOT NULL DEFAULT 0,
  vat decimal(5,2) NOT NULL DEFAULT 10,
  description text NULL,
  method longtext NULL,
  storage varchar(255) NOT NULL DEFAULT '',
  shelf_life int(11) NOT NULL DEFAULT 0,
  extra_allergens varchar(255) NOT NULL DEFAULT '',
  photo_url varchar(500) NOT NULL DEFAULT '',
  visible tinyint(1) NOT NULL DEFAULT 1,
  notes text NULL,
  updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY  (id),
  KEY course (course)
) $c;");

        dbDelta("CREATE TABLE $ri (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  recipe_id bigint(20) unsigned NOT NULL,
  ingredient_id bigint(20) unsigned NULL,
  subrecipe_id bigint(20) unsigned NULL,
  qty decimal(12,3) NOT NULL DEFAULT 0,
  unit varchar(5) NOT NULL DEFAULT 'g',
  note varchar(255) NOT NULL DEFAULT '',
  sort int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY  (id),
  KEY recipe_id (recipe_id)
) $c;");

        dbDelta("CREATE TABLE $men (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  name varchar(190) NOT NULL,
  description text NULL,
  price decimal(10,2) NOT NULL DEFAULT 0,
  child_price decimal(10,2) NOT NULL DEFAULT 0,
  visible tinyint(1) NOT NULL DEFAULT 1,
  sort int(11) NOT NULL DEFAULT 0,
  updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY  (id)
) $c;");

        dbDelta("CREATE TABLE $mi (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  menu_id bigint(20) unsigned NOT NULL,
  recipe_id bigint(20) unsigned NOT NULL,
  sort int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY  (id),
  KEY menu_id (menu_id)
) $c;");

        update_option('rss17_db_version', RSS17_DB_VERSION);
    }

    /* ---------------------------------------------------------------- campi */

    public static function ingredient_fields()
    {
        return [
            'name' => 's', 'label_name' => 's', 'category' => 's', 'supplier' => 's', 'unit' => 'unit',
            'package_qty' => 'f', 'package_price' => 'f', 'piece_weight' => 'f', 'yield_pct' => 'f',
            'allergens' => 'list', 'traces' => 'list', 'vegan' => 'b', 'vegetarian' => 'b',
            'kcal' => 'f', 'fat' => 'f', 'saturated' => 'f', 'carbs' => 'f', 'sugars' => 'f',
            'fiber' => 'f', 'protein' => 'f', 'salt' => 'f', 'notes' => 't',
        ];
    }

    public static function recipe_fields()
    {
        return [
            'name' => 's', 'course' => 'course', 'is_base' => 'b', 'portions' => 'f', 'final_weight' => 'f',
            'sale_price' => 'f', 'vat' => 'f', 'description' => 't', 'method' => 'html', 'storage' => 's',
            'shelf_life' => 'i', 'extra_allergens' => 'list', 'photo_url' => 'url', 'visible' => 'b', 'notes' => 't',
        ];
    }

    public static function menu_fields()
    {
        return ['name' => 's', 'description' => 't', 'price' => 'f', 'child_price' => 'f', 'visible' => 'b', 'sort' => 'i'];
    }

    /** Pulisce i dati in ingresso secondo il tipo di ogni campo. */
    public static function clean(array $in, array $fields)
    {
        $out = [];
        foreach ($fields as $k => $type) {
            if (!array_key_exists($k, $in)) {
                continue;
            }
            $v = $in[$k];
            switch ($type) {
                case 'f':
                    $out[$k] = round((float) str_replace(',', '.', (string) $v), 4);
                    break;
                case 'i':
                    $out[$k] = (int) $v;
                    break;
                case 'b':
                    $out[$k] = $v && $v !== 'false' ? 1 : 0;
                    break;
                case 't':
                    $out[$k] = sanitize_textarea_field((string) $v);
                    break;
                case 'html':
                    $out[$k] = wp_kses_post((string) $v);
                    break;
                case 'url':
                    $out[$k] = esc_url_raw((string) $v);
                    break;
                case 'unit':
                    $out[$k] = in_array($v, ['kg', 'l', 'pz'], true) ? $v : 'kg';
                    break;
                case 'course':
                    $out[$k] = array_key_exists($v, rss17_courses()) ? $v : 'primo';
                    break;
                case 'list':
                    $list = is_array($v) ? $v : explode(',', (string) $v);
                    $valid = array_keys(rss17_allergens());
                    $out[$k] = implode(',', array_values(array_intersect(array_map('sanitize_key', $list), $valid)));
                    break;
                default:
                    $out[$k] = sanitize_text_field((string) $v);
            }
        }
        return $out;
    }

    /* ---------------------------------------------------------------- lettura */

    public static function ingredients()
    {
        global $wpdb;
        return array_map([__CLASS__, 'cast_ingredient'], $wpdb->get_results('SELECT * FROM ' . self::t('ingredients') . ' ORDER BY name', ARRAY_A));
    }

    public static function ingredient($id)
    {
        global $wpdb;
        $r = $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . self::t('ingredients') . ' WHERE id = %d', $id), ARRAY_A);
        return $r ? self::cast_ingredient($r) : null;
    }

    public static function cast_ingredient($r)
    {
        foreach ($r as $k => $v) {
            if (in_array($k, ['id'], true)) {
                $r[$k] = (int) $v;
            } elseif (in_array($k, ['vegan', 'vegetarian'], true)) {
                $r[$k] = (bool) $v;
            } elseif (in_array($k, ['allergens', 'traces'], true)) {
                $r[$k] = $v === '' ? [] : explode(',', $v);
            } elseif ($v === null) {
                $r[$k] = '';
            } elseif (is_numeric($v) && !in_array($k, ['name', 'label_name', 'category', 'supplier', 'notes', 'unit'], true)) {
                $r[$k] = (float) $v;
            }
        }
        return $r;
    }

    public static function recipes()
    {
        global $wpdb;
        return array_map([__CLASS__, 'cast_recipe'], $wpdb->get_results('SELECT * FROM ' . self::t('recipes') . ' ORDER BY is_base, course, name', ARRAY_A));
    }

    public static function recipe($id)
    {
        global $wpdb;
        $r = $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . self::t('recipes') . ' WHERE id = %d', $id), ARRAY_A);
        if (!$r) {
            return null;
        }
        $r = self::cast_recipe($r);
        $r['items'] = self::recipe_items($id);
        return $r;
    }

    public static function recipe_items($id)
    {
        global $wpdb;
        $rows = $wpdb->get_results($wpdb->prepare('SELECT * FROM ' . self::t('recipe_items') . ' WHERE recipe_id = %d ORDER BY sort, id', $id), ARRAY_A);
        return array_map(function ($i) {
            return [
                'ingredient_id' => $i['ingredient_id'] ? (int) $i['ingredient_id'] : null,
                'subrecipe_id'  => $i['subrecipe_id'] ? (int) $i['subrecipe_id'] : null,
                'qty'  => (float) $i['qty'],
                'unit' => $i['unit'],
                'note' => $i['note'],
            ];
        }, $rows);
    }

    public static function cast_recipe($r)
    {
        foreach (['id', 'shelf_life'] as $k) {
            $r[$k] = (int) $r[$k];
        }
        foreach (['portions', 'final_weight', 'sale_price', 'vat'] as $k) {
            $r[$k] = (float) $r[$k];
        }
        foreach (['description', 'method', 'notes'] as $k) {
            $r[$k] = (string) $r[$k];
        }
        $r['is_base'] = (bool) $r['is_base'];
        $r['visible'] = (bool) $r['visible'];
        $r['extra_allergens'] = $r['extra_allergens'] === '' ? [] : explode(',', $r['extra_allergens']);
        return $r;
    }

    public static function menus()
    {
        global $wpdb;
        $menus = $wpdb->get_results('SELECT * FROM ' . self::t('menus') . ' ORDER BY sort, name', ARRAY_A);
        return array_map(function ($m) {
            return self::cast_menu($m);
        }, $menus);
    }

    public static function menu($id)
    {
        global $wpdb;
        $m = $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . self::t('menus') . ' WHERE id = %d', $id), ARRAY_A);
        return $m ? self::cast_menu($m) : null;
    }

    public static function cast_menu($m)
    {
        global $wpdb;
        $m['id'] = (int) $m['id'];
        $m['description'] = (string) $m['description'];
        $m['price'] = (float) $m['price'];
        $m['child_price'] = (float) $m['child_price'];
        $m['visible'] = (bool) $m['visible'];
        $m['sort'] = (int) $m['sort'];
        $m['recipes'] = array_map('intval', $wpdb->get_col($wpdb->prepare('SELECT recipe_id FROM ' . self::t('menu_items') . ' WHERE menu_id = %d ORDER BY sort, id', $m['id'])));
        return $m;
    }

    /* ---------------------------------------------------------------- scrittura */

    public static function save_ingredient($data, $id = 0)
    {
        global $wpdb;
        $row = self::clean($data, self::ingredient_fields());
        $row['updated_at'] = current_time('mysql');
        if ($id) {
            $wpdb->update(self::t('ingredients'), $row, ['id' => $id]);
            return $id;
        }
        if (empty($row['name'])) {
            return new WP_Error('rss17_name', 'Il nome è obbligatorio', ['status' => 400]);
        }
        $wpdb->insert(self::t('ingredients'), $row);
        return (int) $wpdb->insert_id;
    }

    public static function save_recipe($data, $id = 0)
    {
        global $wpdb;
        $row = self::clean($data, self::recipe_fields());
        $row['updated_at'] = current_time('mysql');
        if ($id) {
            $wpdb->update(self::t('recipes'), $row, ['id' => $id]);
        } else {
            if (empty($row['name'])) {
                return new WP_Error('rss17_name', 'Il nome è obbligatorio', ['status' => 400]);
            }
            $wpdb->insert(self::t('recipes'), $row);
            $id = (int) $wpdb->insert_id;
        }
        if (isset($data['items']) && is_array($data['items'])) {
            $wpdb->delete(self::t('recipe_items'), ['recipe_id' => $id]);
            foreach (array_values($data['items']) as $n => $it) {
                $ing = !empty($it['ingredient_id']) ? (int) $it['ingredient_id'] : null;
                $sub = !empty($it['subrecipe_id']) ? (int) $it['subrecipe_id'] : null;
                if ((!$ing && !$sub) || (int) $sub === (int) $id) {
                    continue; // riga vuota o ricetta che contiene sé stessa
                }
                $wpdb->insert(self::t('recipe_items'), [
                    'recipe_id' => $id,
                    'ingredient_id' => $ing,
                    'subrecipe_id' => $ing ? null : $sub,
                    'qty'  => (float) str_replace(',', '.', (string) ($it['qty'] ?? 0)),
                    'unit' => in_array($it['unit'] ?? 'g', ['g', 'ml', 'pz', 'porz'], true) ? $it['unit'] : 'g',
                    'note' => sanitize_text_field($it['note'] ?? ''),
                    'sort' => $n,
                ]);
            }
        }
        return $id;
    }

    public static function save_menu($data, $id = 0)
    {
        global $wpdb;
        $row = self::clean($data, self::menu_fields());
        $row['updated_at'] = current_time('mysql');
        if ($id) {
            $wpdb->update(self::t('menus'), $row, ['id' => $id]);
        } else {
            if (empty($row['name'])) {
                return new WP_Error('rss17_name', 'Il nome è obbligatorio', ['status' => 400]);
            }
            $wpdb->insert(self::t('menus'), $row);
            $id = (int) $wpdb->insert_id;
        }
        if (isset($data['recipes']) && is_array($data['recipes'])) {
            $wpdb->delete(self::t('menu_items'), ['menu_id' => $id]);
            foreach (array_values($data['recipes']) as $n => $rid) {
                $wpdb->insert(self::t('menu_items'), ['menu_id' => $id, 'recipe_id' => (int) $rid, 'sort' => $n]);
            }
        }
        return $id;
    }

    public static function delete($type, $id)
    {
        global $wpdb;
        if ($type === 'ingredient') {
            $used = (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . self::t('recipe_items') . ' WHERE ingredient_id = %d', $id));
            if ($used) {
                return new WP_Error('rss17_in_use', "L'ingrediente è usato in $used ricette: toglilo prima dalle ricette.", ['status' => 409]);
            }
            $wpdb->delete(self::t('ingredients'), ['id' => $id]);
        } elseif ($type === 'recipe') {
            $used = (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . self::t('recipe_items') . ' WHERE subrecipe_id = %d', $id));
            if ($used) {
                return new WP_Error('rss17_in_use', "La ricetta è usata come semilavorato in $used ricette.", ['status' => 409]);
            }
            $wpdb->delete(self::t('recipes'), ['id' => $id]);
            $wpdb->delete(self::t('recipe_items'), ['recipe_id' => $id]);
            $wpdb->delete(self::t('menu_items'), ['recipe_id' => $id]);
        } elseif ($type === 'menu') {
            $wpdb->delete(self::t('menus'), ['id' => $id]);
            $wpdb->delete(self::t('menu_items'), ['menu_id' => $id]);
        }
        return true;
    }

    /* ---------------------------------------------------------------- dati iniziali */

    /**
     * Ingredientistica di base: valori nutrizionali medi per 100 g di parte edibile (indicativi,
     * da verificare con scheda tecnica del fornitore o tabelle CREA). Prezzi a zero: vanno inseriti.
     */
    public static function seed()
    {
        // nome, etichetta, categoria, unità, resa%, allergeni, vegano, vegetariano, kcal, grassi, saturi, carbo, zuccheri, fibre, proteine, sale
        $rows = [
            ['Farina 00', 'farina di grano tenero tipo 00', 'Farine e cereali', 'kg', 100, 'glutine', 1, 1, 340, 0.7, 0.1, 77, 1.7, 2.2, 11, 0],
            ['Semola rimacinata', 'semola rimacinata di grano duro', 'Farine e cereali', 'kg', 100, 'glutine', 1, 1, 345, 1.2, 0.2, 72, 3, 3, 12, 0],
            ['Pasta secca di semola', 'pasta di semola di grano duro', 'Farine e cereali', 'kg', 100, 'glutine', 1, 1, 355, 1.5, 0.3, 71, 3.5, 3, 13, 0],
            ['Riso Carnaroli', 'riso', 'Farine e cereali', 'kg', 100, '', 1, 1, 350, 0.6, 0.2, 79, 0.2, 1, 7, 0],
            ['Pane comune', 'pane (farina di grano tenero, acqua, lievito, sale)', 'Farine e cereali', 'kg', 100, 'glutine', 1, 1, 270, 1.5, 0.3, 54, 3, 3, 9, 1.2],
            ['Pangrattato', 'pangrattato (farina di grano tenero, lievito, sale)', 'Farine e cereali', 'kg', 100, 'glutine', 1, 1, 360, 3.5, 0.8, 70, 4, 4, 12, 1.3],
            ['Uova intere', 'uova', 'Uova e latticini', 'pz', 88, 'uova', 0, 1, 140, 10, 3, 0.7, 0.7, 0, 12.5, 0.35],
            ['Latte intero', 'latte', 'Uova e latticini', 'l', 100, 'latte', 0, 1, 64, 3.6, 2.3, 4.8, 4.8, 0, 3.3, 0.1],
            ['Panna fresca', 'panna (latte)', 'Uova e latticini', 'l', 100, 'latte', 0, 1, 335, 35, 22, 3, 3, 0, 2.3, 0.08],
            ['Burro', 'burro (latte)', 'Uova e latticini', 'kg', 100, 'latte', 0, 1, 750, 83, 52, 0.6, 0.6, 0, 0.8, 0.02],
            ['Parmigiano Reggiano', 'Parmigiano Reggiano DOP (latte, sale, caglio)', 'Uova e latticini', 'kg', 95, 'latte', 0, 0, 400, 29, 19, 0, 0, 0, 33, 1.6],
            ['Mozzarella', 'mozzarella (latte)', 'Uova e latticini', 'kg', 100, 'latte', 0, 1, 255, 19.5, 13, 0.7, 0.7, 0, 18.7, 0.5],
            ['Ricotta vaccina', 'ricotta (siero di latte, latte)', 'Uova e latticini', 'kg', 100, 'latte', 0, 1, 145, 10.9, 7, 3.5, 3.5, 0, 8.8, 0.2],
            ['Olio extravergine di oliva', "olio extravergine di oliva", 'Oli e condimenti', 'l', 100, '', 1, 1, 899, 99.9, 14.5, 0, 0, 0, 0, 0],
            ['Sale fino', 'sale', 'Oli e condimenti', 'kg', 100, '', 1, 1, 0, 0, 0, 0, 0, 0, 0, 99.8],
            ['Zucchero', 'zucchero', 'Oli e condimenti', 'kg', 100, '', 1, 1, 400, 0, 0, 100, 100, 0, 0, 0],
            ['Aceto di vino', 'aceto di vino (contiene solfiti)', 'Oli e condimenti', 'l', 100, 'solfiti', 1, 1, 18, 0, 0, 0.6, 0.6, 0, 0, 0],
            ['Vino bianco', 'vino bianco (contiene solfiti)', 'Oli e condimenti', 'l', 100, 'solfiti', 1, 1, 70, 0, 0, 0.6, 0.6, 0, 0.1, 0],
            ['Senape', 'senape', 'Oli e condimenti', 'kg', 100, 'senape', 1, 1, 70, 4, 0.2, 5, 3, 3, 4.5, 3],
            ['Pomodori pelati', 'pomodori pelati', 'Ortaggi', 'kg', 100, '', 1, 1, 22, 0.2, 0, 3, 3, 1, 1.2, 0.05],
            ['Passata di pomodoro', 'passata di pomodoro', 'Ortaggi', 'kg', 100, '', 1, 1, 30, 0.2, 0, 5, 4.5, 1.5, 1.3, 0.05],
            ['Cipolla', 'cipolla', 'Ortaggi', 'kg', 85, '', 1, 1, 28, 0.1, 0, 5.7, 4.2, 1.1, 1, 0.03],
            ['Carota', 'carota', 'Ortaggi', 'kg', 90, '', 1, 1, 35, 0.2, 0, 7.6, 7.6, 3.1, 1.1, 0.2],
            ['Sedano', 'sedano', 'Ortaggi', 'kg', 80, 'sedano', 1, 1, 20, 0.2, 0, 2.4, 2.4, 1.6, 2.3, 0.3],
            ['Aglio', 'aglio', 'Ortaggi', 'kg', 80, '', 1, 1, 45, 0.6, 0.1, 8.4, 8.4, 2.3, 0.9, 0],
            ['Patate', 'patate', 'Ortaggi', 'kg', 83, '', 1, 1, 85, 1, 0.1, 18, 0.4, 1.6, 2.1, 0],
            ['Zucchine', 'zucchine', 'Ortaggi', 'kg', 90, '', 1, 1, 14, 0.1, 0, 1.4, 1.4, 1.2, 1.3, 0],
            ['Funghi porcini', 'funghi porcini', 'Ortaggi', 'kg', 85, '', 1, 1, 26, 0.7, 0.1, 1, 1, 2.5, 3.9, 0],
            ['Basilico', 'basilico', 'Ortaggi', 'kg', 70, '', 1, 1, 40, 0.8, 0, 5, 0.3, 1.6, 3.1, 0],
            ['Limoni', 'limone', 'Frutta', 'kg', 70, '', 1, 1, 11, 0, 0, 2.3, 2.3, 1.9, 0.6, 0],
            ['Noci sgusciate', 'noci', 'Frutta secca', 'kg', 100, 'frutta_guscio', 1, 1, 690, 68, 6.3, 5.1, 3, 6.2, 14.3, 0],
            ['Mandorle sgusciate', 'mandorle', 'Frutta secca', 'kg', 100, 'frutta_guscio', 1, 1, 600, 55, 4.2, 4.6, 3.7, 12.7, 22, 0],
            ['Pinoli', 'pinoli', 'Frutta secca', 'kg', 100, 'frutta_guscio', 1, 1, 595, 50, 3.6, 4, 3.6, 4.5, 31.9, 0],
            ['Arachidi tostate', 'arachidi', 'Frutta secca', 'kg', 100, 'arachidi', 1, 1, 600, 50, 8, 8.5, 4, 8, 29, 0],
            ['Semi di sesamo', 'semi di sesamo', 'Frutta secca', 'kg', 100, 'sesamo', 1, 1, 590, 50, 7, 1, 0.3, 11.8, 18, 0],
            ['Salsa di soia', 'salsa di soia (soia, frumento, sale)', 'Oli e condimenti', 'l', 100, 'soia,glutine', 1, 1, 60, 0.1, 0, 5.6, 0.4, 0.8, 8, 14.5],
            ['Carne macinata di manzo', 'carne di bovino', 'Carne', 'kg', 100, '', 0, 0, 200, 14, 5.8, 0, 0, 0, 19, 0.15],
            ['Petto di pollo', 'petto di pollo', 'Carne', 'kg', 95, '', 0, 0, 100, 0.8, 0.3, 0, 0, 0, 23.3, 0.15],
            ['Filetto di manzo', 'filetto di bovino', 'Carne', 'kg', 90, '', 0, 0, 125, 5, 2, 0, 0, 0, 20.5, 0.15],
            ['Pancetta', 'pancetta di suino (sale, spezie)', 'Carne', 'kg', 100, '', 0, 0, 450, 45, 17, 0, 0, 0, 13, 3],
            ['Orata', 'orata', 'Pesce', 'kg', 45, 'pesce', 0, 0, 120, 3.8, 0.9, 1, 0, 0, 19.7, 0.2],
            ['Gamberi', 'gamberi', 'Pesce', 'kg', 50, 'crostacei', 0, 0, 70, 0.6, 0.1, 2.9, 0, 0, 13.6, 0.4],
            ['Cozze', 'cozze', 'Pesce', 'kg', 30, 'molluschi', 0, 0, 85, 2.7, 0.5, 3.4, 0, 0, 11.7, 0.7],
            ['Calamari', 'calamari', 'Pesce', 'kg', 80, 'molluschi', 0, 0, 70, 1.7, 0.4, 0.6, 0, 0, 12.6, 0.4],
            ['Lievito di birra fresco', 'lievito di birra', 'Varie', 'kg', 100, '', 1, 1, 80, 0.4, 0.1, 1.1, 0, 7, 12, 0.1],
            ['Cioccolato fondente', 'cioccolato fondente (pasta di cacao, zucchero, burro di cacao, emulsionante: lecitina di soia)', 'Dolci', 'kg', 100, 'soia', 1, 1, 545, 33, 20, 51, 46, 9, 6.6, 0],
            ['Acqua', 'acqua', 'Varie', 'l', 100, '', 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
        ];
        foreach ($rows as $r) {
            self::save_ingredient([
                'name' => $r[0], 'label_name' => $r[1], 'category' => $r[2], 'unit' => $r[3],
                'package_qty' => 1, 'package_price' => 0, 'piece_weight' => $r[3] === 'pz' ? 55 : 0,
                'yield_pct' => $r[4], 'allergens' => $r[5], 'vegan' => $r[6], 'vegetarian' => $r[7],
                'kcal' => $r[8], 'fat' => $r[9], 'saturated' => $r[10], 'carbs' => $r[11], 'sugars' => $r[12],
                'fiber' => $r[13], 'protein' => $r[14], 'salt' => $r[15],
                'notes' => 'Valori nutrizionali indicativi: verificare con la scheda del fornitore.',
            ]);
        }
    }
}
