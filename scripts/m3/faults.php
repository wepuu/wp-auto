<?php
// Disposable test container only. No TLS termination on its private loopback.
add_filter('rest_url',fn($url)=>set_url_scheme($url,'https'));
add_filter('wp_insert_post_data',function($data) {
    if ($data['post_title']==='M3 rollback') $data['post_title']='M3 changed';
    return $data;
});
add_action('transition_post_status',function($new,$old,$post) {
    if ($new==='publish' && $old==='draft') {
        add_post_meta($post->ID,'m3_count',1);
        if ($post->post_title==='M3 delayed') {
            // Hold the response after the transaction has committed.
            add_action('shutdown',static function(){ sleep(2); },0);
        }
    }
},10,3);
