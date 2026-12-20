=== Ricettario SS17 ===
Requires at least: 5.8
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later

Ricettario professionale per la ristorazione: ricette e semilavorati, food cost, calcolo automatico degli allergeni (Reg. UE 1169/2011), valori nutrizionali, etichette, menu tecnico e libro ingredienti, porzionamento, lista della spesa, portale clienti e API REST.

== Installazione ==
1. Bacheca WordPress → Plugin → Aggiungi nuovo → Carica plugin → scegli ricettario-ss17.zip → Installa → Attiva.
2. Compare la voce "Ricettario" nel menu della bacheca (amministratori e editori).
3. All'attivazione vengono create 5 tabelle MySQL (prefisso wp_rss17_) e caricati ~47 ingredienti di base con valori nutrizionali indicativi e prezzo a zero.

== Shortcode ==
[ricettario_menu id="1"]            menu con piatti, allergeni, ingredienti, valori nutrizionali e filtro allergie
[ricettario_piatti portata="primo"] tutti i piatti visibili (portata facoltativa)
[ricettario_allergeni menu="1"]     tabella allergeni di un menu (senza "menu": tutti i piatti visibili)

== API REST ==
Base: /wp-json/ricettario/v1   Autenticazione: utente WordPress con permesso manage_ricettario, oppure chiave API (header X-Ricettario-Key o parametro ?key=).
GET/POST /ingredients, GET/POST/DELETE /ingredients/{id}
GET/POST /recipes, GET/POST/DELETE /recipes/{id}, POST /recipes/{id}/duplicate, GET /recipes/{id}/scale?portions=N
GET/POST /menus, GET/POST/DELETE /menus/{id}, GET /menus/{id}/matrix, GET /matrix
POST /shopping {menu_id, covers} oppure {items:[{id, portions}]}
GET /export/agenda (piatti e menu nel formato dell'Agenda), GET/POST /backup
Pubblici: GET /meta, /public/recipes?course=, /public/menus, /public/menus/{id}
