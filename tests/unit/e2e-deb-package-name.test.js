const path = require('path');
const fs = require('fs');
const fse = require('fs-extra');
const vm = require('vm');
const asar = require('@electron/asar');

jest.mock('@base-client/electron-builder', () => require('../helpers/mock-electron-builder'));

describe('E2E: 配置包名 → 实际编译常量 → Linux installer 复用检查', () => {
    let root;
    let oldCwd;
    beforeAll(() => {
        root = fs.mkdtempSync(path.join(__dirname, '../fixtures/deb-package-name-'));
        fse.copySync(path.join(__dirname, '../fixtures/minimal-pack'), root);
        fs.writeFileSync(path.join(root, 'src/main/index.js'), 'module.exports = { debPackageName: __BC_BUILD__.debPackageName };');
        fs.writeFileSync(path.join(root, 'src/main/pkg.js'), 'module.exports = { debPackageName: __BC_BUILD__.debPackageName };');
        fs.writeFileSync(path.join(root, 'electron-builder.config.js'), `
            const fs = require('fs');
            module.exports = ({ cliOptions }) => {
                fs.appendFileSync(__dirname + '/config-calls.txt', '1\\n');
                return { appId: 'com.test.debname', deb: { packageName: cliOptions.sign ? 'quyujiance' : 'guojiajiance' } };
            };
        `);
        oldCwd = process.cwd();
        process.chdir(root);
    });
    afterAll(() => {
        process.chdir(oldCwd);
        expect(path.dirname(root)).toBe(path.resolve(__dirname, '../fixtures'));
        expect(path.basename(root)).toMatch(/^deb-package-name-/);
        fse.removeSync(root);
    });

    function readCompiled(relative) {
        const module = { exports: {} };
        vm.runInNewContext(fs.readFileSync(path.join(root, relative), 'utf8'), { module, exports: module.exports });
        return module.exports;
    }

    test('函数配置只求值一次；宿主收到配置值；同名复用通过、改名在调用打包器前被拒绝', async () => {
        const { runCommand } = require('../../src/cli/index');
        const pack = require('../../src/cli/commands/pack');
        const installer = require('../../src/cli/commands/installer');
        const builder = require('@base-client/electron-builder');
        const options = { env: 'prod', platform: 'linux', arch: 'x64' };
        await runCommand(pack, { ...options, dir: true });
        expect(fs.readFileSync(path.join(root, 'config-calls.txt'), 'utf8')).toBe('1\n');
        expect(readCompiled('app/main/index.js').debPackageName).toBe('guojiajiance');
        const config = builder._getLastCall().config;
        expect(config.deb.packageName).toBe('guojiajiance');
        expect(config.extraMetadata.baseClient.debPackageName).toBe('guojiajiance');

        // 外部 electron-builder 用 mock 代替；按它收到的 extraMetadata 构造真实 asar，验证读取实际归档的边界。
        const stage = path.join(root, 'host-stage');
        fse.outputJsonSync(path.join(stage, 'package.json'), { ...require(path.join(root, 'package.json')), ...config.extraMetadata });
        const archive = path.join(root, 'dist/linux-unpacked/resources/app.asar');
        fse.ensureDirSync(path.dirname(archive));
        await asar.createPackage(stage, archive);
        builder._clearLastCall();
        await runCommand(installer, options);
        expect(builder._getLastCall().prepackaged).toBe(path.join(root, 'dist/linux-unpacked'));
        expect(fs.readFileSync(path.join(root, 'config-calls.txt'), 'utf8')).toBe('1\n1\n');

        const ctx = { command: 'installer', target: 'app', cliOptions: { ...options, sign: true } };
        require('../../src/config/builder-config').preloadBuilderConfig(ctx);
        builder._clearLastCall();
        await expect(installer.action(ctx)).rejects.toThrow(/guojiajiance.*quyujiance.*pack --dir/);
        expect(builder._getLastCall()).toBeNull();
    }, 120000);

    test('pack --pkg-only 不注入宿主 deb 包名', async () => {
        const { runCommand } = require('../../src/cli/index');
        await runCommand(require('../../src/cli/commands/pack'), { env: 'prod', pkgOnly: true });
        expect(readCompiled('app/main/pkg.js').debPackageName).toBeUndefined();
    }, 120000);
});
