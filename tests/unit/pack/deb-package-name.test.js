const path = require('path');
const os = require('os');
const fse = require('fs-extra');
const asar = require('@electron/asar');
const { resolveDebPackageName, applyDebPackageName, assertDebPackageName } = require('../../../src/pack/deb-package-name');
const { buildInfoPlugin } = require('../../../src/config/presets/build-info-plugin');

const pkg = { name: 'demo-client', version: '1.0.0', productName: 'Demo Client' };

test('显式 deb 包名优先，注入值与实际打包值、宿主记录相同，保留其他配置', () => {
    const config = {
        deb: { packageName: 'quyujiance', architecture: 'arm64', fpm: ['--deb-priority=optional'] },
        extraMetadata: { main: 'main/loader.js', baseClient: { other: true } },
    };
    const info = {};
    applyDebPackageName(config, pkg, info);
    expect(config.deb.packageName).toBe('quyujiance');
    expect(config.deb.architecture).toBe('arm64');
    expect(config.deb.fpm).toEqual(['--deb-priority=optional']);
    expect(config.extraMetadata.main).toBe('main/loader.js');
    expect(config.extraMetadata.baseClient).toEqual({ other: true, debPackageName: 'quyujiance' });
    expect(buildInfoPlugin(info).definitions['__BC_BUILD__.debPackageName']).toBe('"quyujiance"');
});

test('未配置 deb.packageName 时沿用 electron-builder 的应用名', () => {
    expect(resolveDebPackageName({}, pkg)).toBe('demo-client');
});

test('默认包名考虑 extraMetadata.name，作用域包名考虑最终 productName', () => {
    expect(resolveDebPackageName({ extraMetadata: { name: 'renamed-client' } }, pkg)).toBe('renamed-client');
    expect(resolveDebPackageName({ productName: 'ScopedClient' }, { ...pkg, name: '@demo/client' })).toBe('ScopedClient');
});

describe('复用实际 Linux 宿主的包名核对', () => {
    let root;
    beforeEach(() => { root = fse.mkdtempSync(path.join(os.tmpdir(), 'bc-deb-name-')); });
    afterEach(() => {
        expect(path.dirname(root)).toBe(os.tmpdir());
        expect(path.basename(root)).toMatch(/^bc-deb-name-/);
        fse.removeSync(root);
    });

    async function archive(metadata) {
        const stage = path.join(root, 'stage');
        fse.outputJsonSync(path.join(stage, 'package.json'), metadata);
        fse.ensureDirSync(path.join(root, 'resources'));
        await asar.createPackage(stage, path.join(root, 'resources/app.asar'));
    }

    test('读取 app.asar 中的 package.json，相同包名可继续', async () => {
        await archive({ baseClient: { debPackageName: 'guojiajiance' } });
        expect(() => assertDebPackageName(root, 'guojiajiance')).not.toThrow();
    });

    test('改名后拒绝复用旧宿主，提示重新 pack --dir', async () => {
        await archive({ baseClient: { debPackageName: 'guojiajiance' } });
        expect(() => assertDebPackageName(root, 'quyujiance')).toThrow(/guojiajiance.*quyujiance.*pack --dir/);
    });

    test('旧产物缺少记录时不能假定与当前配置一致', async () => {
        await archive({ name: 'old-client' });
        expect(() => assertDebPackageName(root, 'guojiajiance')).toThrow(/缺失.*pack --dir/);
    });

    test('asar:false 的宿主从 resources/app/package.json 读取', () => {
        fse.outputJsonSync(path.join(root, 'resources/app/package.json'), { baseClient: { debPackageName: 'quyujiance' } });
        expect(() => assertDebPackageName(root, 'quyujiance')).not.toThrow();
    });

    test('缺少宿主或记录损坏时给出重新构建的说明', () => {
        expect(() => assertDebPackageName(root, 'guojiajiance')).toThrow(/无法读取.*pack --dir/);
        fse.outputFileSync(path.join(root, 'resources/app/package.json'), '{');
        expect(() => assertDebPackageName(root, 'guojiajiance')).toThrow(/无法读取.*pack --dir/);
    });
});
