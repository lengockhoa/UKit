// @test-size small
// Lane vi (batch 31) — per-row closure cases (part B) for the owner-report-from-proof
// renderer scripts/release/owner-report-from-proof.mjs. Each case asserts every clause of that
// row's family sentence in the rendered summary, the honest ledger state and the verbatim ledger
// gap. Rows closed in this file: the remaining 39 ledger rows (V5-20:484, V5-xx:498, V5-xx:485, V5-xx:499, V5-xx:497, V5-20:203/205/211/216, V5-03:484). The contract cases live in
// vi-owner-report-contract.test.js; the beforeAll render and the assertion helpers are shared,
// verbatim, via vi-owner-report-helpers.mjs.
//
// Cases: 39 (one literal it() per ledger row)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { assertItem, render, cleanupRender } from './vi-owner-report-helpers.mjs';

beforeAll(() => {
  render();
});

afterAll(() => {
  cleanupRender();
});

describe('lane vi — owner-report-from-proof closes its rows by rendering from tracked proof (rows B)', () => {
  it('[V5-20:484] an toàn selector V5-20 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-20:484'));
  it('[V5-01:498] bằng chứng và quyết định của V5-01 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-01:498'));
  it('[V5-02:498] bằng chứng và quyết định của V5-02 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-02:498'));
  it('[V5-03:498] bằng chứng và quyết định của V5-03 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-03:498'));
  it('[V5-04:498] bằng chứng và quyết định của V5-04 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-04:498'));
  it('[V5-05:498] bằng chứng và quyết định của V5-05 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-05:498'));
  it('[V5-06:498] bằng chứng và quyết định của V5-06 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-06:498'));
  it('[V5-12:498] bằng chứng và quyết định của V5-12 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-12:498'));
  it('[V5-15:498] bằng chứng và quyết định của V5-15 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-15:498'));
  it('[V5-16:498] bằng chứng và quyết định của V5-16 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-16:498'));
  it('[V5-17:498] bằng chứng và quyết định của V5-17 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-17:498'));
  it('[V5-20:498] bằng chứng và quyết định của V5-20 tái sử dụng được qua ledger trace, proof JSON và batch records', () => assertItem('V5-20:498'));
  it('[V5-01:485] giữ test V5-01 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-01:485'));
  it('[V5-02:485] giữ test V5-02 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-02:485'));
  it('[V5-03:485] giữ test V5-03 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-03:485'));
  it('[V5-04:485] giữ test V5-04 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-04:485'));
  it('[V5-06:485] giữ test V5-06 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-06:485'));
  it('[V5-12:485] giữ test V5-12 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-12:485'));
  it('[V5-14:485] giữ test V5-14 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-14:485'));
  it('[V5-15:485] giữ test V5-15 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-15:485'));
  it('[V5-17:485] giữ test V5-17 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-17:485'));
  it('[V5-20:485] giữ test V5-20 nêu đủ 3 điều kiện final tests, review, package conditions với bằng chứng đã commit', () => assertItem('V5-20:485'));
  it('[V5-01:499] V5-01 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-01:499'));
  it('[V5-02:499] V5-02 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-02:499'));
  it('[V5-04:499] V5-04 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-04:499'));
  it('[V5-05:499] V5-05 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-05:499'));
  it('[V5-06:499] V5-06 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-06:499'));
  it('[V5-12:499] V5-12 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-12:499'));
  it('[V5-16:499] V5-16 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-16:499'));
  it('[V5-17:499] V5-17 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-17:499'));
  it('[V5-20:499] V5-20 hoàn tất mọi việc còn phục hồi được trước khi gửi tổng kết, điều kiện mở nêu ở mục giới hạn', () => assertItem('V5-20:499'));
  it('[V5-04:497] điều kiện còn lại của V5-04 nêu blocker thật và điều kiện resume an toàn, không bịa liên kết A-NN', () => assertItem('V5-04:497'));
  it('[V5-12:497] điều kiện còn lại của V5-12 nêu blocker thật và điều kiện resume an toàn, không bịa liên kết A-NN', () => assertItem('V5-12:497'));
  it('[V5-17:497] điều kiện còn lại của V5-17 nêu blocker thật và điều kiện resume an toàn, không bịa liên kết A-NN', () => assertItem('V5-17:497'));
  it('[V5-20:203] báo cáo đủ 4 mệnh đề verified work, current requirements, measurements, open conditions trỏ đúng mục', () => assertItem('V5-20:203'));
  it('[V5-20:205] phân biệt đủ 4 trạng thái source, package, registry, consumer thật với giá trị cụ thể', () => assertItem('V5-20:205'));
  it('[V5-20:211] renderer giữ thiết lập owner, bảo vệ ownership và chỉ ghi đúng 2 tệp output', () => assertItem('V5-20:211'));
  it('[V5-20:216] benchmark chép số liệu nguyên văn từ tệp đã commit và renderer từ chối khi thiếu bằng chứng', () => assertItem('V5-20:216'));
  it('[V5-03:484] an toàn selector V5-03 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-03:484'));
});
