const path = require('path');
const fse = require('fs-extra');
const asar = require('@electron/asar');

/** 与 electron-builder 的 FpmTarget 使用同一默认包名规则。 */
function resolveDebPackageName(builderConfig, pkgJson) {
    if (builderConfig.deb?.packageName != null) return builderConfig.deb.packageName;
    const { AppInfo } = require(require.resolve('@base-client/app-builder-lib/out/appInfo', {
        paths: [path.dirname(require.resolve('@base-client/electron-builder'))],
    }));
    const metadata = { ...pkgJson, ...builderConfig.extraMetadata };
    return new AppInfo({ metadata, config: builderConfig }).linuxPackageName;
}

/** 仅完整宿主 pack 调用：安装配置、编译常量、产物记录共用一个值。 */
function applyDebPackageName(builderConfig, pkgJson, buildInfo) {
    const packageName = resolveDebPackageName(builderConfig, pkgJson);
    builderConfig.deb = { ...builderConfig.deb, packageName };
    buildInfo.debPackageName = packageName;
    builderConfig.extraMetadata = {
        ...builderConfig.extraMetadata,
        baseClient: { ...builderConfig.extraMetadata?.baseClient, debPackageName: packageName },
    };
}

/** Linux installer 读取实际复用的宿主，拒绝用新包名包装旧编译结果。 */
function assertDebPackageName(unpackedPath, expectedName) {
    const resources = path.join(unpackedPath, 'resources');
    const archive = path.join(resources, 'app.asar');
    let recordedName;
    try {
        const metadata = fse.existsSync(archive)
            ? JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'))
            : fse.readJsonSync(path.join(resources, 'app', 'package.json'));
        recordedName = metadata.baseClient?.debPackageName;
    } catch (error) {
        throw new Error(`[base-client] 无法读取宿主的 deb 包名记录，请重新运行 pack --dir：${error.message}`);
    }
    if (!recordedName || recordedName !== expectedName) {
        throw new Error(
            `[base-client] 宿主记录的 deb 包名（${recordedName || '缺失'}）与当前配置（${expectedName}）不一致，请重新运行 pack --dir`,
        );
    }
}

module.exports = { resolveDebPackageName, applyDebPackageName, assertDebPackageName };
