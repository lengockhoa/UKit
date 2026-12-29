import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { loadBm25Cache } from '../../src/core/memory/bm25Cache.js';
import { docTermStats, rankDocs, tokenize } from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';

const TEXTS = [
  'Sao lưu cơ sở dữ liệu lúc hai giờ sáng và giữ bảy bản gần nhất',
  'Phiên đăng nhập hết hạn sau mười lăm phút không thao tác',
  'Bàn đã đặt cọc không được chuyển cho khách vãng lai',
  'Nhân viên kho chỉ được sửa số lượng, không được sửa giá bán',
  'Gửi mã OTP qua nhà mạng Viettel, dự phòng bằng email',
  'Ảnh sản phẩm tải lên phải nén xuống dưới 500KB trước khi lưu',
  'Đổi trả hàng trong bảy ngày, phải còn nguyên tem và hộp',
  'Tỷ giá ngoại tệ cập nhật từ Vietcombank mỗi sáng thứ hai',
  'Font chữ giao diện dùng Be Vietnam Pro cỡ mười bốn',
  'Thông báo đẩy không gửi sau chín giờ tối',
  'Phòng họp đặt trước tối đa hai tuần',
  'The deploy script retries the upload three times',
];
const docs = TEXTS.map((text, i) => ({ id: `d${String(i).padStart(2, '0')}`, type: 'project_rule', text }));
const ids = (query, corpus = docs) => rankDocs(corpus, query, { limit: 5 }).ranked.map((r) => r.doc.id);

describe('recall of Vietnamese notes', () => {
  it.each([
    ['sao luu co so du lieu', 'd00'],
    ['phien dang nhap het han', 'd01'],
    ['dieu kien doi tra hang', 'd06'],
    ['phiên dang nhap hết han', 'd01'],
  ])('finds the note when the accents are left out: %s', (query, id) => {
    expect(ids(query)[0]).toBe(id);
  });

  it('ranks the note with the same accents first', () => {
    const pair = [
      { id: 'a', type: 'project_rule', text: 'bàn giao ca tối' },
      { id: 'b', type: 'project_rule', text: 'ban giao ca toi' },
    ];
    expect(ids('ban giao ca toi', pair)[0]).toBe('b');
    expect(ids('bàn giao ca tối', pair)[0]).toBe('a');
  });

  it('puts what exact matching finds first for a query typed with accents', () => {
    const pair = [
      { id: 'plain', type: 'project_rule', text: 'ban giao ca toi' },
      { id: 'exact', type: 'project_rule', text: 'bàn giao ca tối cho quản lý cửa hàng chi nhánh sau khi đếm tiền' },
    ];
    expect(ids('bàn giao ca tối', pair)).toEqual(['exact', 'plain']);
  });

  it('does not match a differently accented word', () => {
    expect(ids('bán giá')).not.toContain('d02');
  });

  it('gives no answer to a plain word that only agrees without accents', () => {
    expect(ids('ban the user from the chat room')).toEqual(ids('ban the user from the chat room', docs.slice(11)));
  });

  it('keeps the alias out of the length and away from exact terms', () => {
    const { tf, length } = docTermStats(docs[1]);
    expect(length).toBe(tokenize(docs[1].text).length);
    expect(tf.has('phien')).toBe(false);
  });

  it('ranks the same through the persisted index', async () => {
    // Nothing is flushed, so the missing folder is never created.
    const cache = await loadBm25Cache(path.join(os.tmpdir(), 'bh24-vi-no-such-project'));
    for (const query of ['phien dang nhap het han', 'phiên đăng nhập hết hạn', 'retries the upload']) {
      const cached = () => rankDocs(docs, query, { limit: 5, statsOf: cache.statsOf }).ranked.map((r) => [r.doc.id, r.score]);
      const direct = rankDocs(docs, query, { limit: 5 }).ranked.map((r) => [r.doc.id, r.score]);
      expect(cached()).toEqual(direct);
      expect(cached()).toEqual(direct); // the second call reads the stored entries
    }
  });
});
