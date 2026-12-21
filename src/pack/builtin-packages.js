const path = require('path');
const fse = require('fs-extra');
const AdmZip = require('adm-zip');

const PACKAGE_RE = /\.(asax|asar)$/i;

/** 整理内置子应用；只写构建产物，不修改源文件或 zip。 */
function stageBuiltinPackages({ sourceDir, pkgDir, distDir, selfName, filter }) {
    const names = new Set();

    function writePackage(name, source) {
        const installedName = name.replace(PACKAGE_RE, '.asar');
        const key = installedName.toLowerCase();
        if (key === selfName.toLowerCase()) {
            throw new Error(`[base-client] 内置包中有与自身包同名的包，落盘名冲突：packages/${installedName}`);
        }
        const target = path.join(pkgDir, installedName);
        if (names.has(key) || fse.existsSync(target)) {
            throw new Error(`[base-client] 内置包落盘名冲突：packages/${installedName}`);
        }
        names.add(key);
        if (Buffer.isBuffer(source)) {
            fse.outputFileSync(target, source);
        } else {
            fse.copySync(source, target);
        }
        fse.copySync(target, path.join(distDir, name.replace(PACKAGE_RE, '.asax')));
    }

    function walk(dir) {
        for (const entry of fse.readdirSync(dir, { withFileTypes: true })) {
            const source = path.join(dir, entry.name);
            if (!filter(source)) continue;
            if (entry.isDirectory()) {
                walk(source);
            } else if (PACKAGE_RE.test(entry.name)) {
                writePackage(entry.name, source);
            } else if (/\.zip$/i.test(entry.name)) {
                let entries;
                try {
                    entries = new AdmZip(source).getEntries();
                } catch (err) {
                    throw new Error(`[base-client] 无法读取内置包 zip：${source}（${err.message}）`, { cause: err });
                }
                for (const zipped of entries) {
                    // 只使用文件名：既展开目录，也避免 zip 条目的路径写到输出目录之外。
                    const name = path.posix.basename(zipped.entryName.replace(/\\/g, '/'));
                    if (!zipped.isDirectory && PACKAGE_RE.test(name)) {
                        writePackage(name, zipped.getData());
                    }
                }
            } else {
                // packages/ 中原有的普通业务文件继续按相对路径复制；zip 的其他内容不提取。
                fse.copySync(source, path.join(pkgDir, path.relative(sourceDir, source)));
            }
        }
    }

    if (fse.existsSync(sourceDir)) walk(sourceDir);
}

module.exports = { stageBuiltinPackages };
