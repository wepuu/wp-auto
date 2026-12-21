<?php
declare(strict_types=1);

// Isolated fixture only. The returned decision is never a publication permit.
function m1_confirmation_outcome(array $entry, array $current, string $action, int $now): string {
    if ($entry['outcome'] !== 'pending') {
        return 'already_final';
    }
    if ($entry['expires'] <= $now) {
        return 'expired';
    }
    if ($action === 'cancel') {
        return 'cancelled';
    }
    if ($action !== 'confirm') {
        return 'invalid_action';
    }
    foreach (['site', 'article', 'revision', 'action', 'publish_at', 'timezone', 'actor'] as $field) {
        if (!isset($current[$field]) || $entry['snapshot'][$field] !== $current[$field]) {
            return 'changed_' . $field;
        }
    }
    return 'verified_demo';
}
