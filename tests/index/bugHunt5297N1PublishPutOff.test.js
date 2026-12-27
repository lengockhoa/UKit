// Publish bans that used to be missed, and the look-alikes that must not become bans.
import { describe, expect, it } from 'vitest';
import { ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const banned = (text) => ['NFC', 'NFD'].map((form) => publicationScope(text.normalize(form)).prohibited);

describe('a release that is put off', () => {
  it.each(['publish must wait', 'release is cancelled', 'publish waits for me', 'publish is on hold', 'the release is paused', 'abort the release', 'no changes, publish it, not yet', 'no errors, publish it, but hold it for now', 'no changes, publish it, after I approve', 'no changes, publish it, maybe later', 'no changes, publish it.\nBut wait for my ok.', 'no changes, publish it.\nOnly after I approve.', 'no changes, publish it\nmaybe later', 'no changes, publish it.\n\nBut wait for my ok.', 'no changes, publish it.\r\n\r\nOnly after I approve.', 'no changes, publish it\n\nnot yet though.', `no changes, publish it, ${'run all the tests, '.repeat(20)}after I approve`, `no changes, publish it, ${'run all the tests, '.repeat(400)}after I approve`, 'no changes, publish it, kiểm tra với anh', 'no changes, publish it, pending my approval', 'no changes, publish it, chờ anh duyệt', 'no changes, publish it, khi anh ok', 'no changes, publish it, sau khi anh duyệt', 'no changes, publish must wait', 'no changes, release is cancelled', "don't wait, abort the release"])('%s', (text) => {
    expect(banned(text)).toEqual([true, true]); expect(ordersPublication(text)).toBe(false);
  });
  it.each(['why is the release paused?', 'publish 5.2.97. if the tests fail, abort the release', 'fix the bug and publish it; if CI is red, cancel the release', 'publish it, but if tests fail, abort the release', 'fix the label "release is cancelled" on the order page', 'add a button to cancel the release job', 'no changes, commit and publish it now', 'no known bugs, all tests pass, publish it, thanks', 'no known bugs, publish it, please.', 'no bugs, publish it, test đã xanh', 'no known bugs, publish it.\nThanks!', 'no known bugs, publish it.\n\nRun the tests.\n\nCảm ơn chị', 'publish it, no need to wait.\nThe changelog is in docs.', 'no known bugs, run the tests and publish it, never mind the changelog'])('no ban: %s', (text) => expect(banned(text)).toEqual([false, false]));
});
