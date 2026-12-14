## 01. Scope
001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.
002. Do not rename the existing columns in the customer report table when exporting data.
003. If the file is too large then split it per month before export, unless the owner asks otherwise.
004. Keep the date format `YYYY-MM-DD` and the time zone `Asia/Ho_Chi_Minh` in every exported file.
005. Run `yarn test tests/reports/export.test.js` after every change to the export module.
006. Do not send customer data to an external service during testing.
## 02. Security
007. Only users with the `reports:export` permission may see the export button.
008. Log every export with the user id, the time and the row count, never the row contents.
009. If the permission is missing, return a 403 error with the message `Bạn không có quyền xuất báo cáo`.
010. Do not store passwords or API keys in export files or logs.
011. Limit each user to 5 exports per minute; above that, return a 429 error.
012. Validate the `from` and `to` input parameters before querying the database.
## 03. Performance
013. Exporting 100,000 rows must finish in under 30 seconds on a standard server.
014. Use a data stream instead of loading the whole table into memory.
015. Process memory must not exceed 512 MB during export.
016. If a query takes longer than 10 seconds, log a warning with the query plan.
017. Do not add a new index to the `orders` table without before and after measurements.
## 04. Delivery
018. Update `CHANGELOG.md` with a new entry for the CSV export feature.
019. Add usage instructions to `docs/reports.md` in Vietnamese.
020. Run the whole test suite in batches before release.
021. Release the patch on the `next` channel first, then move it to `latest`.
022. If a verification step fails, stop the release and report the error verbatim.
023. Keep other people's uncommitted changes in the same working directory.
024. Report the final result in Vietnamese with clear sections for the owner.
