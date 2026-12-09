/* 统一学区数据源：内置快照兜底，本地已下载快照优先，后台检查 GitHub Pages 更新。 */
(() => {
  // 只拆分顶层小区名单，保留括号别名以及“一、二期”等分期枚举。
  const isRange = value => /[\r\n]|包括以下|地段|范围|编号|交界|以东|以南|以西|以北/.test(String(value || ''));
  const splitHomes = value => {
    const text = String(value || '').trim();
    if (!text || isRange(text)) return text ? [text] : [];
    const parts = [];
    let depth = 0, part = '';
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if ('（('.includes(char)) depth += 1;
      if ('）)'.includes(char)) depth = Math.max(0, depth - 1);
      const phaseList = /[一二三四五六七八九十\d]$/.test(part)
        && /^[一二三四五六七八九十\d]+(?:[、，,][一二三四五六七八九十\d]+)*[期栋座区]/.test(text.slice(i + 1));
      if (!depth && /[、，,；;]/.test(char) && !phaseList) {
        if (part.trim()) parts.push(part.trim());
        part = '';
      } else part += char;
    }
    if (part.trim()) parts.push(part.trim());
    return parts;
  };
  const normalizeHome = value => String(value || '').replace(/[\s（）()·、，,.-]/g, '')
    .replace(/(小区|花园|广场|名苑|住宅楼)(?=[一二三四五六七八九十\d]+期$|$)/g, '').toLowerCase();
  const homeInfo = value => {
    const names = { 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9', 十: '10' };
    const phase = String(value).match(/([一二三四五六七八九十\d]+(?:[、，,][一二三四五六七八九十\d]+)*)期/);
    return {
      key: normalizeHome(value),
      base: normalizeHome(String(value).replace(/[（(]?[一二三四五六七八九十\d]+(?:[、，,][一二三四五六七八九十\d]+)*期[）)]?/g, '')),
      phases: phase ? phase[1].split(/[、，,]/).map(p => names[p] || p) : []
    };
  };
  const compatible = (a, b) => !a.phases.length || !b.phases.length || a.phases.some(p => b.phases.includes(p));
  const relatedHomes = (initial, all) => {
    const seeds = initial.filter(home => !isRange(home));
    if (!seeds.length) return initial;
    const constraints = seeds.map(homeInfo);
    const related = new Set(seeds);
    let changed = true;
    while (changed) {
      changed = false;
      for (const home of all) {
        if (isRange(home) || related.has(home)) continue;
        const info = homeInfo(home);
        // 通用名称可以补全当前分期的中学，但不能再把其他分期带进来。
        if (!constraints.some(seed => compatible(seed, info))) continue;
        if ([...related].some(value => {
          const other = homeInfo(value);
          return compatible(info, other) && ((info.base.length >= 2 && info.base === other.base)
            || (info.key.length >= 4 && other.key.length >= 4
              && (info.key.includes(other.key) || other.key.includes(info.key))));
        })) {
          related.add(home);
          changed = true;
        }
      }
    }
    return [...related];
  };
  globalThis.SchoolHomeSearch = { splitHomes, normalize: normalizeHome, isRange, relatedHomes };
  const OFFICIAL_SOURCES = new Set([
    'https://nszs.szns.gov.cn/visitnsgbxyxqdt',
    'https://nszs.szns.gov.cn/visitnsgbcyxqdt',
    'https://zs.szft.gov.cn/visitftgbxyxqdt',
    'https://zs.szft.gov.cn/visitftgbcyxqdt'
  ]);
  // GitHub Pages is published from the repository's /pages directory, rather
  // than from the domain root. Keep this explicit for native App WebViews,
  // whose local capacitor:// origin cannot infer the public path.
  const defaultRemoteBase = 'https://xiukeung.github.io/pages/school/';
  const rawGitHubDataUrl = 'https://raw.githubusercontent.com/xiuKeung/Pages/main/school/school-districts-official.json';
  const remoteBase = /^https?:$/.test(location.protocol)
    ? new URL('./', location.href).href
    : defaultRemoteBase;
  const normalize = raw => {
    if (!raw || !Array.isArray(raw.schools)) return null;
    const sources = Array.isArray(raw.sources) ? raw.sources : [];
    if (sources.some(source => !OFFICIAL_SOURCES.has(source))) return null;
    const schools = raw.schools
      .filter(school => school && typeof school.name === 'string' && Array.isArray(school.homes))
      .map(({ district, level, name, homes }) => ({ district, level, name, homes: [...new Set(homes.flatMap(splitHomes))] }));
    if (!schools.length) return null;
    return {
      updatedAt: Number(raw.updatedAt || Date.parse(raw.exportedAt) || 0),
      exportedAt: raw.exportedAt || new Date(Number(raw.updatedAt || 0)).toISOString(),
      sources,
      schools
    };
  };
  const apply = data => {
    const normalized = normalize(data);
    if (!normalized) return false;
    globalThis.NanshanDistrictData = normalized;
    return true;
  };
  const readJson = async url => {
    const nativeHttp = globalThis.Capacitor?.Plugins?.CapacitorHttp;
    if (globalThis.NativeStore?.isNative?.() && nativeHttp?.get) {
      const response = await nativeHttp.get({ url, headers: { 'Cache-Control': 'no-cache' } });
      return typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    }
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`远程数据请求失败（${response.status}）`);
    return response.json();
  };
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  const builtIn = normalize(globalThis.NanshanDistrictData) || { updatedAt: 0, schools: [], sources: [] };
  let current = builtIn;
  apply(builtIn);

  async function readRemoteDataset() {
    try {
      const versionUrl = new URL('data-version.json', remoteBase);
      versionUrl.searchParams.set('t', String(Date.now()));
      const version = await readJson(versionUrl.href);
      const remoteUpdatedAt = Number(version.updatedAt || 0);
      const dataUrl = new URL(version.dataUrl || 'school-districts-official.json', remoteBase);
      dataUrl.searchParams.set('v', String(remoteUpdatedAt || Date.now()));
      const data = normalize(await readJson(dataUrl.href));
      if (!data || (remoteUpdatedAt && Number(data.updatedAt || 0) < remoteUpdatedAt)) {
        throw new Error('GitHub Pages 学区数据校验失败');
      }
      return data;
    } catch (pagesError) {
      // GitHub Pages 尚未发布或临时不可达时，直接使用同一仓库的公开原始数据作兜底。
      const fallback = normalize(await readJson(`${rawGitHubDataUrl}?v=${Date.now()}`));
      if (!fallback) throw pagesError;
      return fallback;
    }
  }

  async function checkForUpdate({ manual = false } = {}) {
    try {
      emit('schooldistrictdatastatus', { state: 'checking', manual });
      const next = await readRemoteDataset();
      if (Number(next.updatedAt || 0) <= Number(current.updatedAt || 0)) {
        emit('schooldistrictdatastatus', { state: 'current', manual, data: current });
        return false;
      }
      await globalThis.NativeStore.saveSchoolDistrictDataset(next);
      current = next;
      apply(next);
      emit('schooldistrictdataupdated', next);
      emit('schooldistrictdatastatus', { state: 'updated', manual, data: next });
      return true;
    } catch (error) {
      console.warn('学区数据更新检查失败：', error);
      emit('schooldistrictdatastatus', { state: 'failed', manual, error });
      return false;
    }
  }

  globalThis.SchoolDistrictDataReady = (async () => {
    await globalThis.NativeStore?.ready?.();
    const stored = await globalThis.NativeStore?.getSchoolDistrictDataset?.();
    const local = normalize(stored);
    if (local && Number(local.updatedAt || 0) > Number(current.updatedAt || 0)) {
      current = local;
      apply(local);
    }
    void checkForUpdate();
    return current;
  })();
  globalThis.SchoolDistrictData = { checkForUpdate, getCurrent: () => current };
})();
