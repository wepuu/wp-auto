location = /m3/wp-admin/admin.php {
    if ($request_method != GET) { return 404; }
    if ($args !~ "^page=wp-auto-connector-consent&consent=[A-Za-z0-9_-]{43}$") { return 404; }
    access_log off;
    error_log /dev/null crit;
    include /opt/wpauto-m1/m3-bcb4a82/login.inc;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "private, no-store" always;
    add_header Referrer-Policy "no-referrer" always;
    proxy_pass http://127.0.0.1:18768/wp-admin/admin.php;
}
