<?php
declare(strict_types=1);

require __DIR__ . '/policy.php';

function expect(string $expected, string $actual): void {
    if ($expected !== $actual) {
        throw new RuntimeException('unexpected_outcome:' . $actual);
    }
}

$snapshot = [
    'site' => 'https://one.test', 'article' => 42, 'revision' => 'revision-3',
    'action' => 'schedule_demo', 'publish_at' => '2027-01-05T01:00:00Z',
    'timezone' => 'Asia/Shanghai', 'actor' => 3,
];
$entry = ['snapshot' => $snapshot, 'expires' => 300, 'outcome' => 'pending'];
expect('verified_demo', m1_confirmation_outcome($entry, $snapshot, 'confirm', 299));
expect('cancelled', m1_confirmation_outcome($entry, $snapshot, 'cancel', 299));
expect('expired', m1_confirmation_outcome($entry, $snapshot, 'confirm', 300));
expect('invalid_action', m1_confirmation_outcome($entry, $snapshot, 'publish', 299));
foreach (array_keys($snapshot) as $key) {
    expect('changed_' . $key, m1_confirmation_outcome($entry, array_replace($snapshot, [$key => 'changed']), 'confirm', 299));
}
foreach (['cancelled', 'verified_demo', 'changed_site'] as $outcome) {
    expect('already_final', m1_confirmation_outcome(array_replace($entry, ['outcome' => $outcome]), $snapshot, 'confirm', 299));
}
echo "14 confirmation policy checks passed\n";
