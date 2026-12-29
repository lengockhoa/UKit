import { describe, expect, it } from 'vitest';
import { compressToolOutput } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const many = (f, n = 200) => Array.from({ length: n }, (_, i) => f(i));
const fold = (text) => text.replace(/\s+/g, ' ');

// what ran, the command, its output, the parts a reader needs to act on the failure
describe('what went wrong survives compression', () => {
  it.each([
    ['node throw','node build.js',[...many(i=>`processed item ${i} of the batch`),'/w/p/build.js:12','    throw new TypeError("bad config value");','    ^','',"TypeError: bad config value",'    at load (/w/p/build.js:12:9)','    at Module._compile (node:internal/modules/cjs/loader:1554:14)','','Node.js v22.1.0'],['TypeError: bad config value','build.js:12']],
    ['python traceback','python manage.py migrate',[...many(i=>`Applying app.${i}_auto... OK`),'Traceback (most recent call last):','  File "/w/p/manage.py", line 22, in <module>','    main()','  File "/w/p/shop/models.py", line 41, in save','    x = d["k"]',"KeyError: 'k'"],["KeyError: 'k'",'shop/models.py", line 41']],
    ['python ValueError','python run.py',[...many(i=>`row ${i} imported`),'Traceback (most recent call last):','  File "/w/p/run.py", line 5, in <module>',"ValueError: invalid literal for int() with base 10: 'x'"],["ValueError: invalid literal",'run.py", line 5']],
    ['go build','go build ./...',[...many(i=>`go: downloading example.com/mod${i} v1.0.${i}`),'# example.com/app/cmd','cmd/main.go:12:3: undefined: foo','cmd/main.go:19:9: cannot use x (variable of type int) as string value in return statement'],['main.go:12:3: undefined: foo','main.go:19:9: cannot use x']],
    ['go test','go test ./... -v',[...many(i=>`=== RUN   TestOk${i}\n--- PASS: TestOk${i} (0.00s)`),'=== RUN   TestBad','    calc_test.go:12: got 4, want 3','--- FAIL: TestBad (0.00s)','FAIL','FAIL\texample.com/app/calc\t0.312s'],['calc_test.go:12: got 4, want 3','TestBad','example.com/app/calc']],
    ['go panic','go run .',[...many(i=>`served request number ${i}`),'panic: boom','','goroutine 1 [running]:','main.main()','\t/w/p/main.go:7 +0x2c','exit status 2'],['panic: boom','main.go:7']],
    ['java','java -jar app.jar',[...many(i=>`INFO started worker number ${i}`),'Exception in thread "main" java.lang.IllegalStateException: pool closed','\tat com.acme.Pool.get(Pool.java:44)','Caused by: java.lang.NullPointerException: url is null','\tat com.acme.Db.open(Db.java:19)'],['IllegalStateException: pool closed','NullPointerException: url is null','Pool.java:44','Db.java:19']],
    ['rust monorepo','cargo build',[...many(i=>`   Compiling crate${i} v0.1.${i}`),'error[E0382]: borrow of moved value: `v`','  --> crates/core/src/lib.rs:5:10','   |','error[E0425]: cannot find value `q` in this scope',' --> crates/cli/src/main.rs:9:2','error: could not compile `core` (lib) due to 2 previous errors'],['E0382','crates/core/src/lib.rs:5:10','E0425','crates/cli/src/main.rs:9:2']],
    ['rust panic','cargo test',[...many(i=>`test ok_${i} ... ok`),'test bad ... FAILED','','---- bad stdout ----',"thread 'bad' panicked at crates/core/lib.rs:20:9:",'assertion `left == right` failed','  left: 4',' right: 5','test result: FAILED. 200 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s'],['crates/core/lib.rs:20:9','left == right','left: 4','right: 5']],
    ['ld','make',[...many(i=>`gcc -c -O2 obj${i}.c -o obj${i}.o`),"/usr/bin/ld: main.o: in function `main':","main.c:(.text+0x5): undefined reference to `foo'",'collect2: error: ld returned 1 exit status','make: *** [Makefile:12: app] Error 1'],["undefined reference to `foo'",'Makefile:12']],
    ['eslint other dirs','npx eslint .',[...many(i=>['',`/w/p/components/Card${i}.tsx`,`  ${i+1}:5  warning  Unexpected any  @typescript-eslint/no-explicit-any`]).flat(),'','/w/p/components/Button.tsx',"  12:5  error  'x' is not defined  no-undef",'','✖ 201 problems (1 error, 200 warnings)'],['components/Button.tsx',"12:5 error 'x' is not defined",'201 problems']],
    ['tsc','npx tsc --noEmit',[...many(i=>`packages/web/a${i}.ts(3,${i+1}): error TS2322: Type 'string' is not assignable to type 'number'.`,60),'Found 60 errors in 60 files.'],['Found 60 errors','a0.ts(3,1)']],
    ['tsc pretty','npx tsc --pretty',[...many(i=>[`packages/web/a${i}.ts:3:${i+1} - error TS2322: Type 'string' is not assignable to type 'number'.`,'','3 const x: number = "a";','        ~','' ],60).flat(),'Found 60 errors in 60 files.'],['Found 60 errors']],
    ['segv','./run-tests',[...many(i=>`case ${i} fine`),'Segmentation fault (core dumped)'],['Segmentation fault']],
    ['notfound','bash deploy.sh',[...many(i=>`uploading asset ${i}`),'deploy.sh: line 9: kubectl: command not found'],['line 9: kubectl: command not found']],
    ['npm enoent','npm run build',[...many(i=>`asset chunk-${i}.js 12 KiB [emitted]`),"npm error code ELIFECYCLE",'npm error errno 137','Killed'],['ELIFECYCLE','137','Killed']],
    ['eacces','./setup.sh',[...many(i=>`copied file number ${i}`),'cp: cannot create regular file \'/etc/x\': Permission denied'],['Permission denied']],
    ['oom','docker build .',[...many(i=>`#12 ${i}.0 step output ${i}`),'#12 ERROR: process "/bin/sh -c npm ci" did not complete successfully: exit code: 137'],['exit code: 137']],
    ['unhandled','node server.js',[...many(i=>`request ${i} 200`),'[UnhandledPromiseRejection: x]','ReferenceError: foo is not defined','    at main (file:///w/p/server.mjs:3:1)'],['ReferenceError: foo is not defined','server.mjs:3:1']],
    ['progress CR','pip install .',[[...many(i=>`Downloading ${i}% |#####     | ${i}.0 MB/s`),'ERROR: No matching distribution found for foo'].join('\r'),'done'],['No matching distribution found for foo']],
    ['vitest diff','npx vitest run',[...many(i=>` ✓ tests/a${i}.test.js (3 tests) 5ms`),' FAIL  tests/sum.test.js > adds','AssertionError: expected 4 to be 5 // Object.is equality','','- Expected','+ Received','','- 5','+ 4','',' ❯ tests/sum.test.js:8:15',' Test Files  1 failed | 200 passed (201)','      Tests  1 failed | 600 passed (601)'],['expected 4 to be 5','tests/sum.test.js:8:15','1 failed | 200 passed','1 failed | 600 passed']],
    ['jest diff','npx jest',[...many(i=>`PASS src/a${i}.test.js`),'FAIL packages/a/sum.test.js','  ● adds numbers','','    expect(received).toBe(expected) // Object.is equality','','    Expected: 5','    Received: 4','','      at Object.<anonymous> (packages/a/sum.test.js:8:15)','','Tests:       1 failed, 200 passed, 201 total'],['adds numbers','Expected: 5','Received: 4','packages/a/sum.test.js:8:15']],
    ['pytest','pytest',[...many(i=>`tests/test_${i}.py ....  [ ${i%100}%]`),'=================================== FAILURES ===================================','_____________________________ test_total _____________________________','>       assert total([1]) == 2','E       assert 1 == 2','','shop/tests_total.py:7: AssertionError','=========================== short test summary info ============================','FAILED shop/tests_total.py::test_total - assert 1 == 2','================== 1 failed, 200 passed in 1.02s =================='],['assert 1 == 2','shop/tests_total.py:7','1 failed, 200 passed']],
    ['pytest collect','pytest -q',[...many(i=>`${'.'.repeat(60)} [ ${i%100}%]`),'ERROR shop/x.py - ModuleNotFoundError: No module named \'foo\'','1 error in 0.10s'],["No module named 'foo'",'1 error in 0.10s']],
    ['playwright','npx playwright test',[...many(i=>`  ✓  ${i+1} [chromium] › e2e/a.spec.ts:${i+1}:5 › works ${i} (1.2s)`),'  ✘  201 [chromium] › e2e/login.spec.ts:9:5 › logs in (5.0s)','','  1) [chromium] › e2e/login.spec.ts:9:5 › logs in ───','','    Error: expect(locator).toBeVisible() failed','','    Timed out 5000ms waiting for expect(locator).toBeVisible()','       at e2e/login.spec.ts:14:30','','  1 failed','    [chromium] › e2e/login.spec.ts:9:5 › logs in','  200 passed (30.1s)'],['login.spec.ts:9:5','toBeVisible() failed','login.spec.ts:14:30','1 failed','200 passed (30.1s)']],
    ['dotnet build','dotnet build',[...many(i=>`  Project${i} -> C:\\p\\bin\\Project${i}.dll`),String.raw`C:\p\Api\Startup.cs(12,5): error CS1002: ; expected [C:\p\Api\Api.csproj]`,'Build FAILED.','    0 Warning(s)','    1 Error(s)'],['Startup.cs(12,5): error CS1002','1 Error(s)']],
    ['gradle','./gradlew build',[...many(i=>`> Task :m${i}:compileJava UP-TO-DATE`),'> Task :app:compileJava FAILED','/w/p/app/A.java:7: error: cannot find symbol','FAILURE: Build failed with an exception.','* What went wrong:',"Execution failed for task ':app:compileJava'.",'BUILD FAILED in 3s'],['A.java:7: error: cannot find symbol',":app:compileJava",'BUILD FAILED in 3s']],
    ['phpunit','vendor/bin/phpunit',[...many(i=>` ✔ Case number ${i}`),'There was 1 failure:','','1) CartTest::testTotal','Failed asserting that 4 matches expected 5.','','/w/p/unit/CartTest.php:19','FAILURES!','Tests: 201, Assertions: 201, Failures: 1.'],['Failed asserting that 4 matches expected 5','CartTest.php:19','Tests: 201']],
    ['php','php artisan x',[...many(i=>`seeded row ${i}`),'PHP Fatal error:  Uncaught TypeError: foo() must be int in /w/p/App/X.php:12'],['X.php:12']],
    ['git push','git push',[...many(i=>`remote: Resolving deltas: ${i}% (${i}/200)`),' ! [rejected]        main -> main (non-fast-forward)',"error: failed to push some refs to 'x'"],['[rejected]','failed to push']],
    ['git merge','git merge x',[...many(i=>`Auto-merging lib${i}.txt`),'CONFLICT (content): Merge conflict in web/app.ts','Automatic merge failed; fix conflicts and then commit the result.'],['Merge conflict in web/app.ts']],
    ['sql','psql -f x.sql',[...many(i=>`INSERT 0 ${i}`),'psql:x.sql:201: ERROR:  duplicate key value violates unique constraint "pk"','DETAIL:  Key (id)=(1) already exists.'],['x.sql:201','DETAIL:  Key (id)=(1)']],
    ['timeout','./long.sh',[...many(i=>`step ${i} ok`),'Command timed out after 120000ms'],['timed out']],
    ['viet','node nhap.js',[...many(i=>`đã nhập dòng ${i}`),'RangeError: số lượng không hợp lệ','    at kiểmTra (/w/p/xử-lý/đơn_hàng.js:12:3)'],['số lượng không hợp lệ','đơn_hàng.js:12:3']],
  ])('%s', (_name, command, lines, needed) => {
    const { summary } = compressToolOutput({ command, stdout: lines.join('\n'), exitCode: 1, projectRoot: '/w/p' });
    expect(needed.filter((part) => !fold(summary).includes(fold(part)))).toEqual([]);
  });

  it('quotes the command and the output with their own punctuation', () => {
    const parts = ['yarn test:unit -- --grep=a,b', 'redis:6379', 'api:latest please pull', '{a:1,b:2}'];
    const { summary } = compressToolOutput({
      command: parts[0],
      stdout: [...many((i) => `pulled layer ${i}`), 'Error: connect ECONNREFUSED redis:6379', 'Error: image registry.acme/api:latest please pull it, {a:1,b:2} is bad'].join('\n'),
      exitCode: 1,
    });
    expect(parts.filter((part) => !summary.includes(part))).toEqual([]);
  });

  it('puts every place under its own error and counts the errors it left out', () => {
    const stdout = many((i) => `error[E0${i}]: bad thing ${i}\n  --> crates/c${i}/src/lib.rs:${i + 1}:2\n   |`).join('\n');
    const { summary } = compressToolOutput({ command: 'cargo build', stdout, exitCode: 101 });
    const lines = summary.split('\n');
    lines.forEach((line, at) => {
      const place = /--> crates\/c(\d+)\//.exec(line);
      if (place) expect(lines[at - 1]).toContain(`bad thing ${place[1]}`);
    });
    expect(summary).toMatch(/\+\d+ more error lines/);
    expect(summary.length).toBeLessThan(6000);
  });

  it('counts rows that only look like findings as findings', () => {
    const stdout = many((i) => `app/m${i}.py:${i}:0: C0114: Missing docstring`).join('\n');
    const { summary } = compressToolOutput({ command: 'pylint app', stdout, exitCode: 16 });
    expect(summary).toMatch(/\+\d+ more findings$/m);
    expect(summary).not.toContain('more error lines');
  });

  it('keeps a staged file apart from an unstaged one', () => {
    const stdout = ['M  src/staged.js', ' M src/unstaged.js', ...many((i) => `?? src/new/file${i}.js`)].join('\n');
    const { summary } = compressToolOutput({ command: 'git status --short', stdout, exitCode: 0 });
    expect(summary).toContain('M  src/staged.js');
    expect(summary).toContain('M src/unstaged.js');
  });

  it('reads UTF-16 output, which has a NUL after every character', () => {
    const text = [...many((i) => `  Project${i} -> C:\\p\\bin\\Project${i}.dll`), String.raw`C:\p\Api\Startup.cs(12,5): error CS1002: ; expected`, 'Build FAILED.', '    1 Error(s)'].join('\r\n');
    const { summary } = compressToolOutput({ command: 'type build.log', stdout: `\ufffd\ufffd${[...text].join('\0')}\0`, exitCode: 1 });
    expect(summary).toContain('Startup.cs(12,5): error CS1002');
    expect(summary).toContain('1 Error(s)');
    expect(summary).not.toContain('\0');
  });
});
