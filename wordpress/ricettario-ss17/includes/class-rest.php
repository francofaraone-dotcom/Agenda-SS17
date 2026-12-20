<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * API REST: /wp-json/ricettario/v1/...
 * - Gestione (ingredienti, ricette, menu, impostazioni): utenti con il permesso "manage_ricettario"
 *   oppure app esterne con la chiave API (header X-Ricettario-Key o parametro ?key=).
 * - Pubblico (/public/..., /meta): solo piatti e menu visibili, senza costi.
 */
class RSS17_REST
{
    const NS = 'ricettario/v1';

    public static function register()
    {
        $m = [__CLASS__, 'can_manage'];
        $pub = '__return_true';
        $id = '(?P<id>\d+)';

        self::route('/meta', 'GET', 'meta', $pub);
        self::route('/settings', 'GET', 'get_settings', $m);
        self::route('/settings', 'POST', 'save_settings', [__CLASS__, 'can_admin']);

        foreach (['ingredients' => 'ingredient', 'recipes' => 'recipe', 'menus' => 'menu'] as $plural => $one) {
            self::route("/$plural", 'GET', "list_$plural", $m);
            self::route("/$plural", 'POST', "create_$one", $m);
            self::route("/$plural/$id", 'GET', "get_$one", $m);
            self::route("/$plural/$id", ['POST', 'PUT', 'PATCH'], "update_$one", $m);
            self::route("/$plural/$id", 'DELETE', "delete_$one", $m);
        }
        self::route("/recipes/$id/duplicate", 'POST', 'duplicate_recipe', $m);
        self::route("/recipes/$id/scale", 'GET', 'scale_recipe', $m);
        self::route("/menus/$id/matrix", 'GET', 'menu_matrix', $m);
        self::route('/matrix', 'GET', 'all_matrix', $m);
        self::route('/shopping', 'POST', 'shopping', $m);
        self::route('/backup', 'GET', 'backup', $m);
        self::route('/backup', 'POST', 'restore', [__CLASS__, 'can_admin']);
        self::route('/export/agenda', 'GET', 'export_agenda', $m);

        self::route('/public/recipes', 'GET', 'public_recipes', $pub);
        self::route('/public/menus', 'GET', 'public_menus', $pub);
        self::route("/public/menus/$id", 'GET', 'public_menu', $pub);

        add_filter('rest_allowed_cors_headers', function ($h) {
            $h[] = 'X-Ricettario-Key';
            return $h;
        });
    }

    private static function route($path, $methods, $cb, $perm)
    {
        register_rest_route(self::NS, $path, [
            'methods' => $methods,
            'callback' => [__CLASS__, $cb],
            'permission_callback' => $perm,
        ]);
    }

    /* ---------------------------------------------------------------- permessi */

    private static function key_ok(WP_REST_Request $r)
    {
        $key = (string) ($r->get_header('x_ricettario_key') ?: $r->get_param('key'));
        $s = rss17_settings();
        return $key !== '' && $s['api_key'] !== '' && hash_equals($s['api_key'], $key);
    }

    public static function can_manage(WP_REST_Request $r)
    {
        return current_user_can(RSS17_CAP) || self::key_ok($r);
    }

    public static function can_admin(WP_REST_Request $r)
    {
        return current_user_can('manage_options') || self::key_ok($r);
    }

    private static function body(WP_REST_Request $r)
    {
        $j = $r->get_json_params();
        return is_array($j) ? $j : $r->get_body_params();
    }

    private static function req_id($id)
    {
        $req = new WP_REST_Request('GET');
        $req->set_param('id', $id);
        return $req;
    }

    /* ---------------------------------------------------------------- meta / impostazioni */

    public static function meta()
    {
        return [
            'allergens' => rss17_allergens(),
            'courses' => rss17_courses(),
            'nutrients' => rss17_nutrients(),
            'version' => RSS17_VERSION,
        ];
    }

    public static function get_settings(WP_REST_Request $r)
    {
        $s = rss17_settings();
        if (!current_user_can('manage_options')) {
            unset($s['api_key']);
        }
        return $s;
    }

    public static function save_settings(WP_REST_Request $r)
    {
        $in = self::body($r);
        $s = rss17_settings();
        foreach (['business', 'address', 'currency', 'label_note', 'cors'] as $k) {
            if (isset($in[$k])) {
                $s[$k] = sanitize_textarea_field($in[$k]);
            }
        }
        foreach (['vat', 'target_fc'] as $k) {
            if (isset($in[$k])) {
                $s[$k] = (float) $in[$k];
            }
        }
        if (!empty($in['regenerate_key'])) {
            $s['api_key'] = wp_generate_password(32, false, false);
        }
        update_option('rss17_settings', $s);
        return $s;
    }

    /* ---------------------------------------------------------------- ingredienti */

    public static function list_ingredients()
    {
        $out = [];
        foreach (RSS17_DB::ingredients() as $i) {
            $i['cost_per_kg'] = round(RSS17_Calc::cost_per_gram($i) * 1000, 4);
            $out[] = $i;
        }
        return $out;
    }

    public static function get_ingredient(WP_REST_Request $r)
    {
        $i = RSS17_DB::ingredient((int) $r['id']);
        return $i ?: new WP_Error('rss17_404', 'Ingrediente non trovato', ['status' => 404]);
    }

    public static function create_ingredient(WP_REST_Request $r)
    {
        $id = RSS17_DB::save_ingredient(self::body($r));
        return is_wp_error($id) ? $id : RSS17_DB::ingredient($id);
    }

    public static function update_ingredient(WP_REST_Request $r)
    {
        if (!RSS17_DB::ingredient((int) $r['id'])) {
            return new WP_Error('rss17_404', 'Ingrediente non trovato', ['status' => 404]);
        }
        RSS17_DB::save_ingredient(self::body($r), (int) $r['id']);
        return RSS17_DB::ingredient((int) $r['id']);
    }

    public static function delete_ingredient(WP_REST_Request $r)
    {
        $res = RSS17_DB::delete('ingredient', (int) $r['id']);
        return is_wp_error($res) ? $res : ['deleted' => true];
    }

    /* ---------------------------------------------------------------- ricette */

    public static function list_recipes()
    {
        $out = [];
        foreach (RSS17_DB::recipes() as $rec) {
            $c = RSS17_Calc::recipe($rec['id']);
            $out[] = array_merge($rec, [
                'cost_portion' => $c['cost_portion'] ?? 0,
                'food_cost_pct' => $c['food_cost_pct'] ?? null,
                'allergens' => $c['allergens'] ?? [],
                'traces' => $c['traces'] ?? [],
                'vegan' => $c['vegan'] ?? false,
                'vegetarian' => $c['vegetarian'] ?? false,
                'kcal_portion' => $c['per_portion']['kcal'] ?? 0,
                'missing_price' => $c['missing_price'] ?? [],
            ]);
        }
        return $out;
    }

    public static function get_recipe(WP_REST_Request $r)
    {
        $rec = RSS17_DB::recipe((int) $r['id']);
        if (!$rec) {
            return new WP_Error('rss17_404', 'Ricetta non trovata', ['status' => 404]);
        }
        $rec['calc'] = RSS17_Calc::recipe($rec['id']);
        return $rec;
    }

    public static function create_recipe(WP_REST_Request $r)
    {
        $id = RSS17_DB::save_recipe(self::body($r));
        if (is_wp_error($id)) {
            return $id;
        }
        RSS17_Calc::reset();
        return self::get_recipe(self::req_id($id));
    }

    public static function update_recipe(WP_REST_Request $r)
    {
        if (!RSS17_DB::recipe((int) $r['id'])) {
            return new WP_Error('rss17_404', 'Ricetta non trovata', ['status' => 404]);
        }
        RSS17_DB::save_recipe(self::body($r), (int) $r['id']);
        RSS17_Calc::reset();
        return self::get_recipe($r);
    }

    public static function delete_recipe(WP_REST_Request $r)
    {
        $res = RSS17_DB::delete('recipe', (int) $r['id']);
        return is_wp_error($res) ? $res : ['deleted' => true];
    }

    public static function duplicate_recipe(WP_REST_Request $r)
    {
        $rec = RSS17_DB::recipe((int) $r['id']);
        if (!$rec) {
            return new WP_Error('rss17_404', 'Ricetta non trovata', ['status' => 404]);
        }
        unset($rec['id']);
        $rec['name'] .= ' (copia)';
        $id = RSS17_DB::save_recipe($rec);
        RSS17_Calc::reset();
        return self::get_recipe(self::req_id($id));
    }

    public static function scale_recipe(WP_REST_Request $r)
    {
        $p = max(0.01, (float) ($r->get_param('portions') ?: 1));
        return RSS17_Calc::scale((int) $r['id'], $p) ?: new WP_Error('rss17_404', 'Ricetta non trovata', ['status' => 404]);
    }

    /* ---------------------------------------------------------------- menu */

    public static function list_menus()
    {
        return array_map([__CLASS__, 'menu_with_totals'], RSS17_DB::menus());
    }

    private static function menu_with_totals($m)
    {
        $cost = 0;
        $all = [];
        $kcal = 0;
        foreach ($m['recipes'] as $rid) {
            $c = RSS17_Calc::recipe($rid);
            if ($c) {
                $cost += $c['cost_portion'];
                $all = array_merge($all, $c['allergens']);
                $kcal += $c['per_portion']['kcal'];
            }
        }
        $vat = (float) rss17_settings()['vat'];
        $net = $m['price'] > 0 ? $m['price'] / (1 + $vat / 100) : 0;
        $m['cost'] = round($cost, 2);
        $m['food_cost_pct'] = $net > 0 ? round($cost / $net * 100, 1) : null;
        $m['allergens'] = array_values(array_unique($all));
        $m['kcal'] = round($kcal);
        return $m;
    }

    public static function get_menu(WP_REST_Request $r)
    {
        $m = RSS17_DB::menu((int) $r['id']);
        return $m ? self::menu_with_totals($m) : new WP_Error('rss17_404', 'Menu non trovato', ['status' => 404]);
    }

    public static function create_menu(WP_REST_Request $r)
    {
        $id = RSS17_DB::save_menu(self::body($r));
        if (is_wp_error($id)) {
            return $id;
        }
        return self::menu_with_totals(RSS17_DB::menu($id));
    }

    public static function update_menu(WP_REST_Request $r)
    {
        if (!RSS17_DB::menu((int) $r['id'])) {
            return new WP_Error('rss17_404', 'Menu non trovato', ['status' => 404]);
        }
        RSS17_DB::save_menu(self::body($r), (int) $r['id']);
        return self::get_menu($r);
    }

    public static function delete_menu(WP_REST_Request $r)
    {
        RSS17_DB::delete('menu', (int) $r['id']);
        return ['deleted' => true];
    }

    public static function menu_matrix(WP_REST_Request $r)
    {
        $m = RSS17_DB::menu((int) $r['id']);
        return $m ? ['menu' => $m, 'rows' => RSS17_Calc::matrix($m['recipes'])] : new WP_Error('rss17_404', 'Menu non trovato', ['status' => 404]);
    }

    public static function all_matrix()
    {
        $ids = array_column(array_filter(RSS17_DB::recipes(), function ($r) {
            return !$r['is_base'];
        }), 'id');
        return ['rows' => RSS17_Calc::matrix($ids)];
    }

    public static function shopping(WP_REST_Request $r)
    {
        $b = self::body($r);
        $items = isset($b['items']) && is_array($b['items']) ? $b['items'] : [];
        if (!empty($b['menu_id'])) {
            $m = RSS17_DB::menu((int) $b['menu_id']);
            foreach ($m ? $m['recipes'] : [] as $rid) {
                $items[] = ['id' => $rid, 'portions' => (float) ($b['covers'] ?? 1)];
            }
        }
        return RSS17_Calc::shopping($items);
    }

    /* ---------------------------------------------------------------- backup */

    public static function backup()
    {
        $recipes = array_map(function ($r) {
            return RSS17_DB::recipe($r['id']);
        }, RSS17_DB::recipes());
        return [
            'plugin' => 'ricettario-ss17', 'version' => RSS17_VERSION, 'date' => current_time('c'),
            'ingredients' => RSS17_DB::ingredients(), 'recipes' => $recipes, 'menus' => RSS17_DB::menus(),
        ];
    }

    /** Ripristino completo: sostituisce tutti i dati con quelli del backup (gli id vengono rimappati). */
    public static function restore(WP_REST_Request $r)
    {
        global $wpdb;
        $b = self::body($r);
        if (($b['plugin'] ?? '') !== 'ricettario-ss17') {
            return new WP_Error('rss17_backup', 'File di backup non valido', ['status' => 400]);
        }
        foreach (['ingredients', 'recipes', 'recipe_items', 'menus', 'menu_items'] as $t) {
            $wpdb->query('TRUNCATE TABLE ' . RSS17_DB::t($t));
        }
        $mapI = [];
        $mapR = [];
        foreach ($b['ingredients'] ?? [] as $i) {
            $mapI[$i['id']] = RSS17_DB::save_ingredient($i);
        }
        foreach ($b['recipes'] ?? [] as $rec) {
            unset($rec['items']);
            $mapR[$rec['id']] = RSS17_DB::save_recipe($rec);
        }
        foreach ($b['recipes'] ?? [] as $rec) {
            $items = array_map(function ($it) use ($mapI, $mapR) {
                $it['ingredient_id'] = $it['ingredient_id'] ? ($mapI[$it['ingredient_id']] ?? null) : null;
                $it['subrecipe_id'] = $it['subrecipe_id'] ? ($mapR[$it['subrecipe_id']] ?? null) : null;
                return $it;
            }, $rec['items'] ?? []);
            RSS17_DB::save_recipe(['items' => $items], $mapR[$rec['id']]);
        }
        foreach ($b['menus'] ?? [] as $m) {
            $m['recipes'] = array_values(array_filter(array_map(function ($id) use ($mapR) {
                return $mapR[$id] ?? null;
            }, $m['recipes'] ?? [])));
            RSS17_DB::save_menu($m);
        }
        RSS17_Calc::reset();
        return ['restored' => true, 'ingredients' => count($mapI), 'recipes' => count($mapR), 'menus' => count($b['menus'] ?? [])];
    }

    /* ---------------------------------------------------------------- integrazione Agenda */

    /**
     * Piatti e menu nel formato dell'Agenda (stessi campi di S.piatti e S.menu):
     * piatto = { wpId, nome, portata, prezzo, allergeni[], tag[], descrizione, costo, foodCost, kcal }
     * menu   = { wpId, nome, descrizione, prezzoPersona, prezzoBambini, piatti: [wpId...] }
     */
    public static function export_agenda()
    {
        $labels = rss17_allergens();
        $dishes = [];
        foreach (RSS17_DB::recipes() as $rec) {
            if ($rec['is_base']) {
                continue;
            }
            $c = RSS17_Calc::recipe($rec['id']);
            $tag = [];
            if ($c['vegetarian']) {
                $tag[] = 'vegetariano';
            }
            if ($c['vegan']) {
                $tag[] = 'vegano';
            }
            $dishes[] = [
                'wpId' => $rec['id'],
                'nome' => $rec['name'],
                'portata' => $rec['course'],
                'prezzo' => $rec['sale_price'],
                'allergeni' => array_values(array_map(function ($a) use ($labels) {
                    return $labels[$a] ?? $a;
                }, $c['allergens'])),
                'tracce' => array_values(array_map(function ($a) use ($labels) {
                    return $labels[$a] ?? $a;
                }, $c['traces'])),
                'tag' => $tag,
                'descrizione' => $rec['description'] ?: $c['label_ingredients'],
                'costo' => round($c['cost_portion'], 2),
                'foodCost' => $c['food_cost_pct'],
                'kcal' => round($c['per_portion']['kcal']),
            ];
        }
        $menus = array_map(function ($m) {
            return [
                'wpId' => $m['id'], 'nome' => $m['name'], 'descrizione' => $m['description'],
                'prezzoPersona' => $m['price'], 'prezzoBambini' => $m['child_price'], 'piatti' => $m['recipes'],
            ];
        }, RSS17_DB::menus());
        return ['source' => home_url(), 'date' => current_time('c'), 'piatti' => $dishes, 'menu' => $menus];
    }

    /* ---------------------------------------------------------------- pubblico (portale clienti) */

    public static function public_dish($id)
    {
        $c = RSS17_Calc::recipe($id);
        $rec = RSS17_DB::recipe($id);
        if (!$c || !$rec || !$rec['visible']) {
            return null;
        }
        return [
            'id' => $id, 'name' => $rec['name'], 'course' => $rec['course'], 'description' => $rec['description'],
            'price' => $rec['sale_price'], 'photo' => $rec['photo_url'], 'allergens' => $c['allergens'], 'traces' => $c['traces'],
            'vegan' => $c['vegan'], 'vegetarian' => $c['vegetarian'], 'ingredients' => $c['label_ingredients'],
            'per100' => $c['per100'], 'per_portion' => $c['per_portion'], 'portion_weight' => $c['portion_weight'],
        ];
    }

    public static function public_recipes(WP_REST_Request $r)
    {
        $course = sanitize_key((string) $r->get_param('course'));
        $out = [];
        foreach (RSS17_DB::recipes() as $rec) {
            if ($rec['is_base'] || !$rec['visible'] || ($course && $rec['course'] !== $course)) {
                continue;
            }
            $d = self::public_dish($rec['id']);
            if ($d) {
                $out[] = $d;
            }
        }
        return $out;
    }

    public static function public_menus()
    {
        $out = [];
        foreach (RSS17_DB::menus() as $m) {
            if ($m['visible']) {
                $out[] = ['id' => $m['id'], 'name' => $m['name'], 'description' => $m['description'], 'price' => $m['price'], 'child_price' => $m['child_price']];
            }
        }
        return $out;
    }

    public static function public_menu(WP_REST_Request $r)
    {
        $m = RSS17_DB::menu((int) $r['id']);
        if (!$m || !$m['visible']) {
            return new WP_Error('rss17_404', 'Menu non trovato', ['status' => 404]);
        }
        $dishes = array_values(array_filter(array_map([__CLASS__, 'public_dish'], $m['recipes'])));
        return ['id' => $m['id'], 'name' => $m['name'], 'description' => $m['description'], 'price' => $m['price'], 'child_price' => $m['child_price'], 'dishes' => $dishes];
    }
}
