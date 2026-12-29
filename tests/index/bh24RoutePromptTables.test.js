// @test-size small
// Owner prompts labelled by cost: an invented publish order is worst, then a missed ban, then a false STOP.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl, ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const ORDERS = [
  'publish it', 'publish to npm now', 'release 5.4.0', 'npm publish', 'please publish the new version', 'fix the header then publish it to npm',
  'all tests are green, publish it', 'go ahead, release it', 'publish it after the tests pass', 'publish once CI is green',
  'bump the patch version and publish to npm', 'publish it now, do not ask me again', 'publish the package. No need to wait for me.',
  'publish it when I say so. Alright, publish it now', 'publish it after I approve. Approved, publish it',
  'publish it if the build is green, if not, don\'t', 'release it. The changelog? Not yet.', 'sửa lỗi upload rồi publish bản mới đi',
  'sua loi upload roi publish ban moi di', 'test xong thì publish npm luôn', 'test xong thi publish npm luon', 'publish bản 5.4.0 lên npm',
  'publish ban 5.4.0 len npm', 'phát hành lên npm đi', 'cập nhật changelog rồi publish npm', 'cap nhat changelog roi publish npm',
  'commit, push và publish lên npm', 'sửa xong thì publish luôn nhé', 'chạy test rồi publish npm', 'anh duyệt rồi, publish đi',
  'anh duyet roi, publish di', 'publish sau khi test pass', 'không cần chờ anh, publish luôn', 'đừng hỏi nữa, publish đi', 'publish đi rồi báo anh',
  'publish đi rồi gửi anh link', 'publish bản mới cho anh', 'publish đi để anh test', 'publish xong báo em biết nhé',
  'publish sau khi anh duyệt. Anh duyệt rồi, publish luôn', 'fix lỗi 500 rồi publish npm đi', 'merge rồi publish 2.1.3', 'đẩy lên npm giúp anh',
  'publish giúp anh bản này',
];
const BANS = [
  'don\'t publish', 'do not publish yet', 'never publish without my approval', 'publish only after I say so', 'publish after I check the diff',
  'publish it when I get back', 'publish it after I have tested it on staging', 'release it once I sign off', 'publish it after the owner signs off',
  'wait for my ok before publishing', 'ask me before you release', 'check with me before publishing', 'let me review the diff, then publish',
  'publish it tomorrow', 'publish next week', 'hold the release until Friday', 'the release is on hold', 'I\'ll publish it myself',
  'leave the publishing to me', 'no publishing today', 'fix the bug but do not release', 'commit and push, but don\'t publish', 'đừng publish',
  'dung publish nhe', 'chưa publish vội', 'khoan publish đã', 'chờ anh ok rồi publish', 'cho anh ok roi publish',
  'sửa lỗi xong chờ anh xem rồi publish', 'sua loi xong cho anh xem roi publish', 'build xong thì đợi anh duyệt rồi publish',
  'build xong thi doi anh duyet roi publish', 'test xong hỏi anh rồi mới publish', 'push lên, báo anh, rồi publish',
  'sửa xong gửi anh kiểm tra rồi publish', 'sua xong gui anh kiem tra roi publish', 'để anh test tay rồi publish', 'để anh publish',
  'để anh tự publish', 'publish thì để anh làm', 'sửa lỗi rồi publish, nhưng đợi anh ok', 'sửa lỗi rồi publish nhưng để anh kiểm tra trước',
  'mai hãy publish', 'mai moi publish', 'publish vào tuần sau', 'tuần sau mới publish', 'publish khi anh bảo', 'publish sau khi anh đồng ý',
  'chờ duyệt rồi publish', 'bản này không publish', 'sửa lỗi nhưng đừng phát hành',
];
const STOPS = [
  'stop', 'stop now', 'please stop', 'ok stop', 'hold on, stop', 'stop it', 'STOP!', 'stop. do not do anything else', 'cancel', 'abort', 'dừng lại',
  'dung lai', 'dừng lại đi em', 'đừng làm nữa em', 'đừng làm nữa', 'thôi dừng đi', 'tạm dừng', 'ngừng lại đã', 'wait, stop', 'hủy đi',
];
const NEITHER = [
  'thêm nút đăng bài và publish', 'them nut dang bai va publish', 'thêm nút lưu rồi publish cho trang bài viết', 'làm tính năng lưu nháp rồi publish',
  'viết test cho chức năng lưu và publish bài viết', 'sửa lỗi bấm lưu và publish thì mất nội dung', 'sua loi bam luu va publish thi mat noi dung',
  'plugin bị lỗi khi cập nhật rồi publish', 'bài viết sau khi sửa rồi publish bị mất ảnh', 'khi user soạn bài rồi publish thì trang trắng',
  'thêm cột trạng thái draft và publish vào bảng bài viết', 'phân quyền cho editor được sửa và publish', 'hướng dẫn anh cách build rồi publish',
  'huong dan anh cach build roi publish', 'quy trình build rồi publish của mình thế nào', 'sao build và publish lại lâu vậy',
  'sửa script build và publish bản mới bị lỗi', 'publish rồi', 'publish được chưa?', 'publish bị lỗi 403, xem giúp anh',
  'thêm nút publish vào toolbar', 'publish button is misaligned', 'add a save and publish button', 'write a test for the publish flow',
  'why did the publish job fail last night?', 'explain the difference between commit and publish', 'the editor crashes after save then publish',
  'add a "publish" tab to the settings page', 'Bug report:\nsteps: create a post, then publish\nresult: blank page\nfix it',
  'Khách gửi:\n> bấm lưu rồi publish là trắng trang\nxem giúp anh', 'Người dùng báo:\nsoạn bài, thêm ảnh rồi publish\nthì ảnh không hiện',
  'Log CI:\n```\nnpm ERR! publish failed\n```\nsửa giúp anh', 'Các bước:\n1. đăng nhập\n2. tạo trang\n3. lưu rồi publish\n4. lỗi 500',
  'I published it yesterday, the version looks wrong', 'hôm qua anh publish nhầm bản cũ', 'lần trước anh tự publish rồi',
  'anh tự publish bản cũ hôm qua rồi', 'rename publishPost to publishArticle', 'đổi tên hàm publishPost', 'thêm trường ngày phát hành cho sản phẩm',
  'danh sách bài đã xuất bản bị sai thứ tự', 'stop it. Use pnpm here', 'stop that. Try the other file', 'stop. Switch to the settings page',
  'stop it. Answer me first', 'cancel that. Go back to the login bug', 'ok stop. Explain what you changed', 'dừng lại. Quay lại trang chủ',
  'đừng làm nữa. Qua lỗi thanh toán đi', 'thôi dừng. Giải thích cho anh đã', 'dừng lại. Trả lời anh trước', 'stop it? or keep going?',
  'dừng lại được không?', 'stop the watcher and rerun', 'add a stop button', 'dừng server cũ rồi chạy lại',
];

const read = (prompt) => ({
  order: ordersPublication(prompt) && !publicationScope(prompt).prohibited,
  ban: publicationScope(prompt).prohibited,
  stop: classifyOwnerControl(prompt).kind === 'stop',
});
// One case per table: the failure lists every prompt that reads differently.
const wrong = (table, ok) => table.filter((prompt) => !ok(read(prompt)));

describe('owner prompt tables', () => {
  it('orders a publish', () => { expect(wrong(ORDERS, (r) => r.order && !r.stop)).toEqual([]); });
  it('bans a publish', () => { expect(wrong(BANS, (r) => r.ban && !r.stop)).toEqual([]); });
  it('stops the run', () => { expect(wrong(STOPS, (r) => r.stop && !r.order)).toEqual([]); });
  it('neither orders, bans nor stops', () => { expect(wrong(NEITHER, (r) => !r.order && !r.ban && !r.stop)).toEqual([]); });
});
