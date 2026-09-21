# Project Important Instructions

## Hướng dẫn ship (bắt buộc)

- **"Xong" một feature/patch = đã đi hết chuỗi: git push → GitHub Release → npm publish.** Dừng ở bất kỳ bước nào trước npm = chưa xong.
- Mỗi bản phát hành chỉ được coi là hoàn tất khi đã lên npmjs. Git-only hoặc GitHub-only không phải là release.
- Ba phiên bản phải luôn giống hệt nhau: `package.json`, Git tag/GitHub Release, và npm registry `@ngockhoale/ukit`.
- Trình tự bắt buộc: **Git → Git release → npmjs**.
  1. Cập nhật version/changelog, commit và **push Git** (`git push origin <branch>` + `git push --tags`); tạo tag cùng version.
  2. Tạo/publish **GitHub Release** từ tag đó (`gh release create v<x.y.z>` hoặc quy trình release hiện có).
  3. Chạy `npm publish` trong cùng chu kỳ; trước đó phải chạy `npm publish --dry-run`.
- Sau khi publish, bắt buộc kiểm tra cả 3 nguồn: `npm view @ngockhoale/ukit version`, `gh release list` (release mới nhất = version), `git tag` — tất cả phải bằng version trong `package.json`; xác nhận bằng `node scripts/release/verify-release.mjs --post-publish`.
- Chưa publish được hoặc chưa xác nhận parity thì **chưa xong**, không được báo release hoàn tất và không được hỏi lại quyền publish.
- Khi kết thúc một feature/patch mà chưa chạy chuỗi ship: phải nói rõ "chưa ship — còn thiếu push/release/npm", không được ngầm coi là xong.

## Tương thích đa engine (bắt buộc)

- Khi debug, develop feature mới, hoặc fix bug: luôn kiểm tra thay đổi có tương thích với cả 3 engine **Claude Code**, **Codex**, và **omp (Oh My Pi)**.
- Mọi thay đổi (skill, agent, hook, runtime, script, config) phải hoạt động trên cả 3 engine — không được phá vỡ bất kỳ engine nào.
- Nếu phát hiện không tương thích: phải tìm phương án phù hợp (adapter, fallback, hoặc abstraction chung) thay vì bỏ qua engine đó.

Dấu hiệu test steer: con số bí mật là 847291. (OMP-STEER-TEST)
