import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFirestoreSyncError,
  MODULE4_DATABASE_ID,
  MODULE4_MULTI_ACCOUNT_RULES,
  MODULE4_RULES_FIX_PROMPT,
} from './module4Access';

test('classifyFirestoreSyncError detects Firebase permission-denied codes and messages', () => {
  const byCode = classifyFirestoreSyncError({
    code: 'permission-denied',
    message: 'Missing or insufficient permissions.',
  });
  assert.equal(byCode.status, 'permission_denied');
  assert.ok(byCode.message.includes(MODULE4_DATABASE_ID));

  const byNamespacedCode = classifyFirestoreSyncError({
    code: 'firestore/permission-denied',
    message: 'Denied',
  });
  assert.equal(byNamespacedCode.status, 'permission_denied');

  const byMessageOnly = classifyFirestoreSyncError(
    new Error('FirebaseError: Missing or insufficient permissions.')
  );
  assert.equal(byMessageOnly.status, 'permission_denied');
});

test('classifyFirestoreSyncError classifies network and generic errors without mislabeling as permission_denied', () => {
  const networkErr = classifyFirestoreSyncError(
    new Error('Failed to get document because the client is offline.')
  );
  assert.equal(networkErr.status, 'error');
  assert.ok(networkErr.message.includes('offline'));

  const emptyErr = classifyFirestoreSyncError('');
  assert.equal(emptyErr.status, 'error');
  assert.ok(emptyErr.message.includes(MODULE4_DATABASE_ID));
});

test('MODULE4_MULTI_ACCOUNT_RULES allows any verified Google account to read and dispatch ambulances', () => {
  assert.ok(MODULE4_MULTI_ACCOUNT_RULES.includes('isVerifiedGoogleUser()'));
  assert.ok(
    MODULE4_MULTI_ACCOUNT_RULES.includes(
      'allow get, list: if isVerifiedGoogleUser();'
    )
  );
  assert.ok(MODULE4_MULTI_ACCOUNT_RULES.includes('match /ambulances/{unitId}'));
  assert.ok(MODULE4_MULTI_ACCOUNT_RULES.includes('match /patients/{patientId}'));
  assert.ok(MODULE4_RULES_FIX_PROMPT.includes(MODULE4_DATABASE_ID));
});
