<?php
/* Disinstallazione: elimina le tabelle e le opzioni del ricettario. Esporta un backup prima! */
if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}
global $wpdb;
foreach (['ingredients', 'recipes', 'recipe_items', 'menus', 'menu_items'] as $t) {
    $wpdb->query('DROP TABLE IF EXISTS ' . $wpdb->prefix . 'rss17_' . $t);
}
foreach (['rss17_settings', 'rss17_db_version', 'rss17_seeded'] as $o) {
    delete_option($o);
}
foreach (['administrator', 'editor'] as $role) {
    $r = get_role($role);
    if ($r) {
        $r->remove_cap('manage_ricettario');
    }
}
