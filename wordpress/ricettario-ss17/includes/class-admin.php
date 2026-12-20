<?php
if (!defined('ABSPATH')) {
    exit;
}

/** Pagina "Ricettario" nella bacheca: un'app a schede (assets/admin.js) che lavora tramite l'API REST. */
class RSS17_Admin
{
    public static function menu()
    {
        add_menu_page('Ricettario', 'Ricettario', RSS17_CAP, 'ricettario', [__CLASS__, 'page'], 'dashicons-carrot', 26);
    }

    public static function assets($hook)
    {
        if ($hook !== 'toplevel_page_ricettario') {
            return;
        }
        wp_enqueue_style('rss17-admin', RSS17_URL . 'assets/admin.css', [], RSS17_VERSION);
        wp_enqueue_script('rss17-admin', RSS17_URL . 'assets/admin.js', [], RSS17_VERSION, true);
        wp_localize_script('rss17-admin', 'RSS17', [
            'api' => esc_url_raw(rest_url(RSS17_REST::NS)),
            'nonce' => wp_create_nonce('wp_rest'),
            'isAdmin' => current_user_can('manage_options'),
            'allergens' => rss17_allergens(),
            'courses' => rss17_courses(),
            'nutrients' => rss17_nutrients(),
            'site' => home_url(),
        ]);
    }

    public static function page()
    {
        echo '<div class="wrap rss17-wrap"><div id="rss17-app"><p>Caricamento del ricettario…</p></div>'
            . '<noscript>Il ricettario richiede JavaScript.</noscript></div>';
    }
}
