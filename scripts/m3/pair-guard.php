<?php
// Disposable M3 installation only. The connector still performs its own authorization.
defined('ABSPATH') || exit;
add_action('admin_post_wp_auto_connector_connect_platform', static function () {
    if (!current_user_can('manage_options') || $_SERVER['REQUEST_METHOD'] !== 'POST') {
        wp_die('M3 denied', '', ['response'=>403]);
    }
    check_admin_referer('wp_auto_connector_connect_platform');
    $connection = (new WPAuto\Connector\Pairing\ConnectionSettings())->load();
    if (($connection['status'] ?? '') !== 'unpaired'
        || !add_option('m3_pair_started', 1, '', false)) {
        nocache_headers();
        wp_die('M3 pairing already started. Do not submit again.', '', ['response'=>409]);
    }
    add_filter('wp_redirect', static function ($url) {
        if (str_contains($url, 'platform_status=pairing_failed')) {
            wp_die('M3 pairing failed. Stop here.', '', ['response'=>409]);
        }
        return $url;
    });
}, 1);
