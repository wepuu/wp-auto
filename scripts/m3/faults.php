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

// Only the separate joint suite checks the real authorization service.
add_filter('pre_http_request',function($value,$args,$url) {
    if ($url!=='https://auth.example.test/v1/publish/check') return $value;
    parse_str($args['body'],$form);
    $claims=json_decode(Firebase\JWT\JWT::urlsafeB64Decode(explode('.',$form['proof'])[1]),true);
    return ['response'=>['code'=>200],'body'=>wp_json_encode(['active'=>true,'challenge'=>$claims['jti']])];
},10,3);

// Simulate the public subdirectory while the test proxy strips it internally.
add_filter('admin_url',static function($url){
    if (isset($_GET['m3_prefix_test'])) return str_replace('/wp-admin/','/m3/wp-admin/',$url);
    return $url;
});
