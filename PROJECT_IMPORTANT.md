# Project Important Instructions

<!--
Add project-specific, non-negotiable AI instructions here.

UKit creates this file only when it is missing. After creation, UKit never rewrites,
merges, formats, chmods, or deletes it. Keep it at or below 6,000 Unicode code
points for complete runtime injection. Do not put credentials or secrets here.
-->

## Hướng dẫn ship (bắt buộc)

- Mỗi bản phát hành chỉ được coi là hoàn tất khi đã lên npmjs. Git-only hoặc GitHub-only không phải là release.
- Ba phiên bản phải luôn giống hệt nhau: `package.json`, Git tag/GitHub Release, và npm registry `@ngockhoale/ukit`.
- Trình tự bắt buộc: **Git → Git release → npmjs**.
  1. Cập nhật version/changelog, commit và push Git; tạo tag cùng version.
  2. Tạo/publish GitHub Release từ tag đó.
  3. Chạy `npm publish` trong cùng chu kỳ; trước đó phải chạy `npm publish --dry-run`.
- Sau khi publish, bắt buộc kiểm tra `npm view @ngockhoale/ukit version` và xác nhận bằng `node scripts/release/verify-release.mjs --post-publish`; cả hai phải bằng version trong `package.json` và Git tag.
- Chưa publish được hoặc chưa xác nhận parity thì **chưa xong**, không được báo release hoàn tất và không được hỏi lại quyền publish.

Dấu hiệu test steer: con số bí mật là 847291. (OMP-STEER-TEST)
