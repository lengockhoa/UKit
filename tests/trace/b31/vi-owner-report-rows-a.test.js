// @test-size small
// Lane vi (batch 31) — per-row closure cases (part A) for the owner-report-from-proof
// renderer scripts/release/owner-report-from-proof.mjs. Each case asserts every clause of that
// row's family sentence in the rendered summary, the honest ledger state and the verbatim ledger
// gap. Rows closed in this file: the first 39 ledger rows in the original lane-vi order (V5-xx:486, V5-xx:494, V5-xx:483, V5-xx:484 through V5-17:484). The contract cases live in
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

describe('lane vi — owner-report-from-proof closes its rows by rendering from tracked proof (rows A)', () => {
  it('[V5-03:486] tổng kết VI của V5-03 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-03:486'));
  it('[V5-04:486] tổng kết VI của V5-04 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-04:486'));
  it('[V5-06:486] tổng kết VI của V5-06 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-06:486'));
  it('[V5-07:486] tổng kết VI của V5-07 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-07:486'));
  it('[V5-12:486] tổng kết VI của V5-12 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-12:486'));
  it('[V5-15:486] tổng kết VI của V5-15 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-15:486'));
  it('[V5-17:486] tổng kết VI của V5-17 nêu kết quả X trên Y yêu cầu đã xác minh và hành vi cụ thể đã xác minh', () => assertItem('V5-17:486'));
  it('[V5-01:494] V5-01 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-01:494'));
  it('[V5-02:494] V5-02 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-02:494'));
  it('[V5-03:494] V5-03 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-03:494'));
  it('[V5-04:494] V5-04 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-04:494'));
  it('[V5-05:494] V5-05 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-05:494'));
  it('[V5-06:494] V5-06 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-06:494'));
  it('[V5-08:494] V5-08 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-08:494'));
  it('[V5-12:494] V5-12 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-12:494'));
  it('[V5-15:494] V5-15 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-15:494'));
  it('[V5-16:494] V5-16 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-16:494'));
  it('[V5-17:494] V5-17 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-17:494'));
  it('[V5-20:494] V5-20 nêu ứng viên cuối chính xác kèm phiên bản, describe và giới hạn host, nền tảng, fixture', () => assertItem('V5-20:494'));
  it('[V5-01:483] phạm vi V5-01 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-01:483'));
  it('[V5-02:483] phạm vi V5-02 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-02:483'));
  it('[V5-03:483] phạm vi V5-03 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-03:483'));
  it('[V5-04:483] phạm vi V5-04 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-04:483'));
  it('[V5-05:483] phạm vi V5-05 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-05:483'));
  it('[V5-06:483] phạm vi V5-06 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-06:483'));
  it('[V5-12:483] phạm vi V5-12 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-12:483'));
  it('[V5-14:483] phạm vi V5-14 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-14:483'));
  it('[V5-15:483] phạm vi V5-15 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-15:483'));
  it('[V5-16:483] phạm vi V5-16 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-16:483'));
  it('[V5-17:483] phạm vi V5-17 nêu nguồn chính tắc và caller người dùng thật, mỗi đường dẫn tồn tại trên đĩa', () => assertItem('V5-17:483'));
  it('[V5-01:484] an toàn selector V5-01 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-01:484'));
  it('[V5-02:484] an toàn selector V5-02 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-02:484'));
  it('[V5-04:484] an toàn selector V5-04 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-04:484'));
  it('[V5-05:484] an toàn selector V5-05 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-05:484'));
  it('[V5-06:484] an toàn selector V5-06 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-06:484'));
  it('[V5-12:484] an toàn selector V5-12 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-12:484'));
  it('[V5-14:484] an toàn selector V5-14 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-14:484'));
  it('[V5-15:484] an toàn selector V5-15 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-15:484'));
  it('[V5-17:484] an toàn selector V5-17 nêu đủ 4 mệnh đề owner-content, compat, permissions, exclusions với trạng thái trung thực', () => assertItem('V5-17:484'));
});
