<?php
if (PHP_SAPI !== 'cli') exit(1);
define('WP_INSTALLING',true);
$_SERVER['HTTP_HOST']='127.0.0.1';
require 'wp-load.php';
require_once ABSPATH.'wp-admin/includes/upgrade.php';
require_once ABSPATH.'wp-admin/includes/plugin.php';
// Before installation get_option('home') may be absent even with WP_HOME defined.
if (!defined('WP_HOME') || !defined('WP_SITEURL') || WP_HOME !== 'http://127.0.0.1'
    || WP_SITEURL !== WP_HOME || is_blog_installed()) exit(2);
add_filter('pre_wp_mail','__return_true');
$setup=wp_install('M3','fixture','fixture@example.test',false,'',wp_generate_password(40));
if (!isset($setup['user_id']) || home_url() !== WP_HOME || site_url() !== WP_SITEURL) exit(3);
wp_set_current_user($setup['user_id']);
if (is_wp_error(activate_plugin('wepuu-auto-connector/wepuu-auto-connector.php'))) exit(1);
echo "M3 installed\n";
