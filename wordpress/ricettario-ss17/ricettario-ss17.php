<?php
/**
 * Plugin Name:       Ricettario SS17 — ricette, food cost, allergeni e valori nutrizionali
 * Description:       Ricettario professionale per la ristorazione: ingredienti con prezzi e valori nutrizionali, ricette e semilavorati, food cost, calcolo automatico degli allergeni (Reg. UE 1169/2011), tabella nutrizionale, etichette alimentari, menu tecnico e libro ingredienti, porzionamento, portale clienti (shortcode) e API REST per l'Agenda.
 * Version:           1.0.0
 * Requires at least: 5.8
 * Requires PHP:      7.4
 * Author:            Agriturismo Statale 17
 * License:           GPL-2.0-or-later
 * Text Domain:       ricettario-ss17
 */

if (!defined('ABSPATH')) {
    exit;
}

define('RSS17_VERSION', '1.0.0');
define('RSS17_DB_VERSION', '1');
define('RSS17_FILE', __FILE__);
define('RSS17_DIR', plugin_dir_path(__FILE__));
define('RSS17_URL', plugin_dir_url(__FILE__));
define('RSS17_CAP', 'manage_ricettario');

require_once RSS17_DIR . 'includes/class-db.php';
require_once RSS17_DIR . 'includes/class-calc.php';
require_once RSS17_DIR . 'includes/class-rest.php';
require_once RSS17_DIR . 'includes/class-admin.php';
require_once RSS17_DIR . 'includes/class-public.php';

register_activation_hook(__FILE__, ['RSS17_DB', 'activate']);

add_action('plugins_loaded', function () {
    if (get_option('rss17_db_version') !== RSS17_DB_VERSION) {
        RSS17_DB::install();
    }
});

add_action('rest_api_init', ['RSS17_REST', 'register']);
add_action('admin_menu', ['RSS17_Admin', 'menu']);
add_action('admin_enqueue_scripts', ['RSS17_Admin', 'assets']);
add_action('init', ['RSS17_Public', 'init']);

/** Elenco ufficiale dei 14 allergeni (Allegato II Reg. UE 1169/2011). Le etichette coincidono con quelle dell'Agenda. */
function rss17_allergens()
{
    return [
        'glutine'   => 'Glutine',
        'crostacei' => 'Crostacei',
        'uova'      => 'Uova',
        'pesce'     => 'Pesce',
        'arachidi'  => 'Arachidi',
        'soia'      => 'Soia',
        'latte'     => 'Latte',
        'frutta_guscio' => 'Frutta a guscio',
        'sedano'    => 'Sedano',
        'senape'    => 'Senape',
        'sesamo'    => 'Sesamo',
        'solfiti'   => 'Solfiti',
        'lupini'    => 'Lupini',
        'molluschi' => 'Molluschi',
    ];
}

/** Portate: stesse chiavi dell'Agenda, così i piatti si importano senza conversioni. */
function rss17_courses()
{
    return [
        'aperitivo' => 'Aperitivo / Benvenuto',
        'antipasto' => 'Antipasti',
        'primo'     => 'Primi',
        'secondo'   => 'Secondi',
        'contorno'  => 'Contorni',
        'buffet'    => 'Buffet / Finger food',
        'dolce'     => 'Dolci & Torta',
        'bevande'   => 'Bevande & Vini',
        'base'      => 'Basi e semilavorati',
    ];
}

/** Nutrienti della dichiarazione nutrizionale obbligatoria (per 100 g). */
function rss17_nutrients()
{
    return [
        'kcal'      => ['Energia', 'kcal'],
        'fat'       => ['Grassi', 'g'],
        'saturated' => ['di cui acidi grassi saturi', 'g'],
        'carbs'     => ['Carboidrati', 'g'],
        'sugars'    => ['di cui zuccheri', 'g'],
        'fiber'     => ['Fibre', 'g'],
        'protein'   => ['Proteine', 'g'],
        'salt'      => ['Sale', 'g'],
    ];
}

function rss17_settings()
{
    $defaults = [
        'business'    => get_bloginfo('name'),
        'address'     => '',
        'vat'         => 10,
        'target_fc'   => 30,
        'api_key'     => '',
        'cors'        => '',
        'currency'    => '€',
        'label_note'  => 'Conservare in frigorifero tra 0 e 4 °C.',
    ];
    return array_merge($defaults, (array) get_option('rss17_settings', []));
}
