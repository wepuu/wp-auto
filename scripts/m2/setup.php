<?php
define('WP_INSTALLING', true);
define('WP_HTTP_BLOCK_EXTERNAL', true);
define('DISABLE_WP_CRON', true);
$_SERVER['HTTP_HOST'] = 'm2.test';
require 'wp-load.php';
require_once ABSPATH . 'wp-admin/includes/upgrade.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
add_filter('pre_wp_mail', '__return_true');
$setup = wp_install('M2', 'fixture', 'fixture@example.test', false, '', wp_generate_password(40));
wp_set_current_user($setup['user_id']);
foreach (['wepuu-auto-connector/wepuu-auto-connector.php','seo-by-rank-math/rank-math.php'] as $plugin) {
    $result = activate_plugin($plugin);
    if (is_wp_error($result)) die("M2 activation_failed\n");
}
echo "M2 passed\n";
