import JSZip from 'jszip';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { openBackupArchive } from './backup-zip-reader.js';

const FORMAT = 'shenzhen-home-tools-backup';
const VERSION = 1;
const BackupFile = registerPlugin('BackupFile');
const validPath = path => typeof path === 'string' && path && !path.startsWith('/') && !path.includes('..') && !path.includes('\\');
const BROWSER_IMAGE_DATABASE = 'shenzhen-viewing-images-v1';
const BROWSER_IMAGE_STORE = 'images';
const toast = text => {
  const node = document.getElementById('toast');
  if (!node) return;
  node.textContent = text;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.textContent = ''; }, 3000);
};
let pageScrollLock;
function lockPageScroll() {
  if (pageScrollLock) { pageScrollLock.count += 1; return; }
  const body = document.body;
  const root = document.documentElement;
  pageScrollLock = {
    count: 1,
    top: window.scrollY,
    body: { position: body.style.position, top: body.style.top, left: body.style.left, right: body.style.right, width: body.style.width, overflow: body.style.overflow },
    rootOverflow: root.style.overflow
  };
  body.style.position = 'fixed';
  body.style.top = `-${pageScrollLock.top}px`;
  body.style.left = '0';
  body.style.right = '0';
  body.style.width = '100%';
  body.style.overflow = 'hidden';
  root.style.overflow = 'hidden';
}
function unlockPageScroll() {
  if (!pageScrollLock || --pageScrollLock.count > 0) return;
  const { body, rootOverflow, top } = pageScrollLock;
  Object.assign(document.body.style, body);
  document.documentElement.style.overflow = rootOverflow;
  pageScrollLock = null;
  window.scrollTo(0, top);
}
function openDialog(dialog) {
  document.activeElement?.blur?.();
  lockPageScroll();
  document.body.append(dialog);
}
function closeDialog(dialog) {
  dialog.remove();
  unlockPageScroll();
}

function showImportProgress(exporting = false) {
  const dialog = document.createElement('div');
  dialog.className = 'import-progress-dialog';
  dialog.innerHTML = '<div class="import-progress-panel" role="status" aria-live="polite" aria-label="正在导入备份"><div class="import-progress-ring"><span>0%</span></div><h3>正在导入备份</h3><p class="import-progress-status">正在准备导入…</p><p class="import-progress-detail">请勿关闭页面或切换应用</p></div>';
  const ring = dialog.querySelector('.import-progress-ring');
  const percent = ring.querySelector('span');
  const status = dialog.querySelector('.import-progress-status');
  const detail = dialog.querySelector('.import-progress-detail');
  if (exporting) {
    dialog.querySelector('h3').textContent = '正在导出备份';
    dialog.querySelector('[role="status"]').setAttribute('aria-label', '正在导出备份');
  }
  openDialog(dialog);
  return {
    update(value, message, hint) {
      const progress = Math.max(0, Math.min(100, Math.round(value)));
      ring.style.setProperty('--progress', `${progress * 3.6}deg`);
      percent.textContent = `${progress}%`;
      if (message) status.textContent = message;
      if (hint) detail.textContent = hint;
    },
    complete(message) {
      ring.classList.add('is-complete');
      ring.style.setProperty('--progress', '360deg');
      percent.textContent = '✓';
      status.textContent = message || '导入完成';
      detail.textContent = '正在刷新数据…';
    },
    finishExport(message, hint, success = true) {
      if (success) ring.style.setProperty('--progress', '360deg');
      percent.textContent = success ? '✓' : '!';
      status.textContent = message;
      detail.textContent = hint;
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '关闭';
      close.addEventListener('click', () => closeDialog(dialog), { once: true });
      dialog.querySelector('.import-progress-panel').append(close);
    },
    close() { if (dialog.isConnected) closeDialog(dialog); }
  };
}

async function backupRead(operation, label) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}超时，请稍后重试`)), 120000);
      })
    ]);
  } finally { clearTimeout(timer); }
}

function fileName() {
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  return `安家笔记备份-${time}.zip`;
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 500);
}

async function clearIOSBackupCache() {
  if (!window.NativeStore.isNative() || Capacitor.getPlatform() !== 'ios') return;
  try {
    const result = await Filesystem.readdir({ path: 'backups', directory: Directory.Cache });
    await Promise.all((result.files || [])
      .filter(file => String(file.name || '').startsWith('安家笔记备份-'))
      .map(file => Filesystem.deleteFile({ path: `backups/${file.name}`, directory: Directory.Cache })));
  } catch (_) {
    // Cache may not have been created yet, which is already clean.
  }
}
void clearIOSBackupCache();

function browserImageStore(mode, action) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(BROWSER_IMAGE_DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(BROWSER_IMAGE_STORE);
    request.onerror = () => reject(request.error || new Error('无法打开浏览器图片库'));
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction(BROWSER_IMAGE_STORE, mode);
      const store = transaction.objectStore(BROWSER_IMAGE_STORE);
      let result;
      try { result = action(store); }
      catch (error) { database.close(); reject(error); return; }
      transaction.oncomplete = () => { database.close(); resolve(result?.result); };
      transaction.onerror = () => { database.close(); reject(transaction.error || result?.error); };
      transaction.onabort = () => { database.close(); reject(transaction.error || new Error('浏览器图片库操作失败')); };
    };
  });
}
const getBrowserImage = id => browserImageStore('readonly', store => store.get(id));
const putBrowserImage = (id, blob) => browserImageStore('readwrite', store => store.put(blob, id));
const deleteBrowserImages = ids => {
  const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!uniqueIds.length) return Promise.resolve();
  return browserImageStore('readwrite', store => uniqueIds.forEach(id => store.delete(id)));
};
const parseImageRefs = value => {
  try { const refs = JSON.parse(value || '[]'); return Array.isArray(refs) ? refs : []; }
  catch (_) { return []; }
};

async function browserPhotosForRecords(records) {
  const photos = [];
  for (const record of records || []) {
    for (const [sortOrder, ref] of parseImageRefs(record.imageRefs).entries()) {
      if (!ref?.id) continue;
      const blob = await getBrowserImage(ref.id);
      if (!blob) continue;
      photos.push({
        id: String(ref.id), recordId: String(record.id), name: ref.name || '房源图片',
        type: ref.type || blob.type || 'image/jpeg', width: ref.width || null, height: ref.height || null,
        sortOrder, createdAt: Number(ref.createdAt || record.updatedAt || Date.now()),
        updatedAt: Number(record.updatedAt || Date.now()), blob
      });
    }
  }
  return photos;
}

async function createBackup(dataOverride = null, progress = null) {
  const native = window.NativeStore.isNative();
  const data = dataOverride || await window.NativeStore.getBackupData();
  // Android 从私有文件流式写入目标 ZIP，不让原图或整个 ZIP 穿过 JS/Base64 桥。
  if (native && Capacitor.getPlatform() === 'android') {
    const files = [];
    const photos = (data.photos || []).map(photo => {
      const originalPath = `images/${photo.id}.original`;
      const thumbnailPath = `images/${photo.id}.thumb.jpg`;
      files.push({ sourcePath: photo.filePath, archivePath: originalPath });
      files.push({ sourcePath: photo.thumbnailPath, archivePath: thumbnailPath });
      return { ...photo, filePath: undefined, thumbnailPath: undefined, blob: undefined,
        archiveOriginalPath: originalPath, archiveThumbnailPath: thumbnailPath };
    });
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const listener = await BackupFile.addListener('backupExportProgress', event => {
      if (event.jobId !== jobId) return;
      if (event.phase === 'choose') {
        progress?.update(85, '请选择备份保存位置', '备份已生成，请在系统窗口确认保存位置');
        return;
      }
      if (event.phase === 'copy') {
        progress?.update(85 + (event.percent || 0) * .14, '正在保存备份文件', '正在写入所选位置，请保持应用在前台');
        return;
      }
      progress?.update(10 + event.percent * .74, '正在生成备份文件',
        `已处理 ${event.completed} / ${event.total} 个图片文件（包含原图和缩略图）`);
    });
    try {
      progress?.update(10, '正在生成备份文件', '完成打包后会打开保存窗口，请保持应用在前台');
      await BackupFile.exportBackup({
        filename: fileName(), jobId,
        manifest: { format: FORMAT, version: VERSION, exportedAt: Date.now() },
        data: { ...data, records: data.records.map(record => ({ ...record, imageRefs: '[]' })), photos },
        files
      });
    } finally { await listener.remove(); }
    return;
  }
  const zip = new JSZip();
  const portablePhotos = [];
  const photos = native ? (data.photos || []) : await browserPhotosForRecords(data.records);
  for (const [index, photo] of photos.entries()) {
    progress?.update(10 + index / Math.max(1, photos.length) * 55, '正在读取房源图片', `第 ${index + 1} / ${photos.length} 张：${photo.name || '房源图片'}`);
    const originalPath = `images/${photo.id}.original`;
    const thumbnailPath = `images/${photo.id}.thumb.jpg`;
    if (native) {
      const [original, thumbnail] = await Promise.all([
        backupRead(window.NativeStore.readPrivateFile(photo.filePath), `读取第 ${index + 1} 张原图`),
        backupRead(window.NativeStore.readPrivateFile(photo.thumbnailPath), `读取第 ${index + 1} 张缩略图`)
      ]);
      zip.file(originalPath, original.data, { base64: true });
      zip.file(thumbnailPath, thumbnail.data, { base64: true });
    } else {
      zip.file(originalPath, photo.blob);
      zip.file(thumbnailPath, await makeBackupThumbnail(photo.blob));
    }
    portablePhotos.push({
      ...photo,
      blob: undefined,
      filePath: undefined,
      thumbnailPath: undefined,
      archiveOriginalPath: originalPath,
      archiveThumbnailPath: thumbnailPath
    });
  }
  zip.file('manifest.json', JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: Date.now() }, null, 2));
  zip.file('data/data.json', JSON.stringify({
    ...data,
    records: data.records.map(record => ({ ...record, imageRefs: '[]' })),
    photos: portablePhotos
  }, null, 2));
  const name = fileName();
  const zipProgress = metadata => progress?.update(65 + metadata.percent * .3, '正在生成 ZIP 备份', `已整理 ${data.records.length} 条记录、${photos.length} 张图片`);
  if (!native) {
    download(await zip.generateAsync({ type: 'blob' }, zipProgress), name);
    return;
  }
  const base64 = await zip.generateAsync({ type: 'base64' }, zipProgress);
  progress?.update(96, '正在打开系统保存窗口', '请在系统窗口中选择保存位置并确认保存');
  const path = `backups/${name}`;
  await Filesystem.writeFile({ path, data: base64, directory: Directory.Cache, recursive: true });
  const uri = await Filesystem.getUri({ path, directory: Directory.Cache });
  try {
    await Share.share({ title: '安家笔记备份', files: [uri.uri], dialogTitle: '导出备份' });
  } finally {
    await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {});
  }
}

async function makeBackupThumbnail(blob) {
  const sourceUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('无法生成备份缩略图'));
      element.src = sourceUrl;
    });
    const longestEdge = Math.max(image.naturalWidth, image.naturalHeight) || 1;
    const scale = Math.min(1, 480 / longestEdge);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const thumbnail = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!thumbnail) throw new Error('无法生成备份缩略图');
    return thumbnail;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function viewingsOnlyBackup(data) {
  return { ...data, checklist: {}, mortgage: [], school: [] };
}

async function chooseBackup(progress) {
  if (window.NativeStore.isNative() && Capacitor.getPlatform() === 'android') {
      const jobId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const listener = await BackupFile.addListener('backupImportProgress', event => {
        if (event.jobId !== jobId) return;
        progress?.update(1 + (event.percent || 0) * .07, '正在读取备份文件',
          `已读取 ${Math.round(event.bytes / 1024 / 1024)} MB，请保持应用在前台`);
      });
      let result;
      try { result = await BackupFile.chooseBackup({ jobId }); }
      finally { await listener.remove(); }
      if (!result?.sessionId || !result.manifest || !result.data) throw new Error('没有读取到备份文件');
      return { nativeSession: result.sessionId, manifest: result.manifest, data: result.data };
  }
  // iOS WKWebView 同样支持文件输入返回 File，无需文件插件将整个 ZIP 编成 Base64。
  const input = document.getElementById('importFile');
  input.accept = '.zip,application/zip';
  return new Promise(resolve => {
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return resolve(null);
      resolve({ file, name: file.name });
    };
    input.click();
  });
}

function chooseImportMode() {
  return new Promise(resolve => {
    const dialog = document.createElement('div');
    dialog.className = 'backup-mode-dialog';
    dialog.innerHTML = '<div class="backup-mode-panel" role="dialog" aria-modal="true" aria-label="选择导入方式"><h3>选择导入方式</h3><p><strong>增量导入</strong>会保留本机已有数据，将备份中的看房记录及图片作为新记录追加导入。</p><p><strong>覆盖导入</strong>会替换本机全部看房记录及图片，不影响购房清单、贷款方案和学区收藏。建议先导出当前看房记录备份。</p><div><button type="button" data-mode="merge">增量导入</button><button type="button" data-mode="replace">覆盖导入</button></div><button type="button" class="cancel" data-mode="cancel">取消</button></div>';
    const finish = mode => { closeDialog(dialog); resolve(mode === 'cancel' ? null : mode); };
    dialog.addEventListener('click', event => {
      if (event.target === dialog) return finish('cancel');
      const button = event.target.closest('[data-mode]');
      if (button) finish(button.dataset.mode);
    });
    openDialog(dialog);
  });
}

function chooseBackupAction() {
  return new Promise(resolve => {
    const dialog = document.createElement('div');
    dialog.className = 'backup-mode-dialog';
    dialog.innerHTML = '<div class="backup-mode-panel" role="dialog" aria-modal="true" aria-label="备份管理"><h3>备份管理</h3><p>导出当前看房记录和图片，或从已有备份恢复看房记录。</p><div><button type="button" data-action="export">导出备份</button><button type="button" data-action="import">导入备份</button></div><button type="button" class="cancel" data-action="cancel">取消</button></div>';
    const finish = action => { closeDialog(dialog); resolve(action === 'cancel' ? null : action); };
    dialog.addEventListener('click', event => {
      if (event.target === dialog) return finish('cancel');
      const button = event.target.closest('[data-action]');
      if (button) finish(button.dataset.action);
    });
    openDialog(dialog);
  });
}

function confirmReplaceImport() {
  return new Promise(resolve => {
    const dialog = document.createElement('div');
    dialog.className = 'backup-mode-dialog';
    dialog.innerHTML = '<div class="backup-mode-panel" role="dialog" aria-modal="true" aria-label="确认覆盖导入"><h3>确认覆盖导入</h3><p>这会删除本机现有的全部看房记录和房源图片，并恢复备份中的看房记录及图片。</p><p>建议你先导出当前看房记录备份。</p><label class="backup-confirm"><input type="checkbox" data-confirm-check> 我已确认要覆盖本机看房记录</label><div><button type="button" data-confirm-replace disabled>确认覆盖导入</button></div><button type="button" class="cancel" data-confirm-cancel>取消</button></div>';
    const confirmButton = dialog.querySelector('[data-confirm-replace]');
    const finish = value => { closeDialog(dialog); resolve(value); };
    dialog.addEventListener('change', event => {
      if (event.target.matches('[data-confirm-check]')) confirmButton.disabled = !event.target.checked;
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target.closest('[data-confirm-cancel]')) return finish(false);
      if (event.target.closest('[data-confirm-replace]') && !confirmButton.disabled) finish(true);
    });
    openDialog(dialog);
  });
}

function chooseExportMode() {
  return new Promise(resolve => {
    const dialog = document.createElement('div');
    dialog.className = 'backup-mode-dialog';
    dialog.innerHTML = '<div class="backup-mode-panel" role="dialog" aria-modal="true" aria-label="选择导出方式"><h3>选择导出方式</h3><p><strong>全量导出</strong>会导出全部看房记录及其图片。</p><p><strong>手动选择记录导出</strong>仅导出你勾选的看房记录及其图片。</p><div><button type="button" data-mode="full">全量导出</button><button type="button" data-mode="records">选择记录</button></div><button type="button" class="cancel" data-mode="cancel">取消</button></div>';
    const finish = mode => { closeDialog(dialog); resolve(mode === 'cancel' ? null : mode); };
    dialog.addEventListener('click', event => {
      if (event.target === dialog) return finish('cancel');
      const button = event.target.closest('[data-mode]');
      if (button) finish(button.dataset.mode);
    });
    openDialog(dialog);
  });
}

async function chooseRecordsForExport() {
  const records = (await window.NativeStore.getViewingRecords()).sort((a, b) => {
    const time = record => record.viewedAt ? Date.parse(`${record.viewedAt}T00:00:00`) : Number(record.updatedAt || record.createdAt || 0);
    return time(b) - time(a);
  });
  if (!records.length) throw new Error('暂无可导出的看房记录');
  const priority = value => ({ focus: ['重点关注', 'focus'], excluded: ['已排除', 'excluded'], normal: ['普通', ''] }[value] || ['普通', '']);
  return new Promise(resolve => {
    const dialog = document.createElement('div');
    dialog.className = 'backup-mode-dialog backup-record-dialog';
    dialog.innerHTML = `<div class="backup-mode-panel backup-record-picker" role="dialog" aria-modal="true" aria-label="选择要导出的记录"><h3>选择要导出的记录</h3><p>仅导出所选记录及其图片。</p><div class="backup-record-list">${records.map(record => { const [label, kind] = priority(record.priority); const esc = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); const building = record.building ? ` · ${esc(record.building)}` : ''; return `<label><input type="checkbox" value="${esc(record.id)}"><span class="backup-record-info"><b>${esc(record.community || '未命名小区')}${building}</b><span><i class="badge ${kind}">${label}</i><small>看房：${esc(record.viewedAt || '未填写')}</small></span></span></label>`; }).join('')}</div><button type="button" class="primary" data-export-selected disabled>导出 0 条记录</button><button type="button" class="cancel" data-cancel>取消</button></div>`;
    const button = dialog.querySelector('[data-export-selected]');
    const update = () => {
      const count = dialog.querySelectorAll('input:checked').length;
      button.disabled = count === 0;
      button.textContent = `导出 ${count} 条记录`;
    };
    dialog.addEventListener('change', update);
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target.closest('[data-cancel]')) { closeDialog(dialog); return resolve(null); }
      if (!event.target.closest('[data-export-selected]')) return;
      const ids = new Set([...dialog.querySelectorAll('input:checked')].map(input => input.value));
      closeDialog(dialog);
      resolve(records.filter(record => ids.has(String(record.id))));
    });
    openDialog(dialog);
  });
}

async function prepareIncrementalRecords(data) {
  const makeId = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const ids = new Map();
  const records = (data.records || []).map(record => {
    const id = makeId();
    ids.set(String(record.id), id);
    return { ...record, id };
  });
  return {
    ...data,
    records,
    photos: (data.photos || []).filter(photo => ids.has(String(photo.recordId))).map(photo => ({
      ...photo, id: makeId(), recordId: ids.get(String(photo.recordId))
    }))
  };
}

async function restoreBrowserBackup(data, zip, mode, progress) {
  const photosByRecord = new Map();
  const importedImageIds = [];
  const existingRecords = mode === 'replace' ? await window.NativeStore.getViewingRecords() : [];
  const oldImageIds = existingRecords.flatMap(record => parseImageRefs(record.imageRefs).map(ref => ref?.id));
  const photoCount = Math.max(data.photos.length, 1);
  let recordsSaved = false;
  try {
    for (const [index, photo] of data.photos.entries()) {
      if (!photo?.id || !photo?.recordId || !validPath(photo.archiveOriginalPath)) {
        throw new Error('备份图片索引不正确');
      }
      const entry = zip.file(photo.archiveOriginalPath);
      if (!entry) throw new Error('备份图片文件缺失');
      const blob = await entry.async('blob');
      await putBrowserImage(String(photo.id), blob);
      importedImageIds.push(String(photo.id));
      const refs = photosByRecord.get(String(photo.recordId)) || [];
      refs.push({
        id: String(photo.id), name: photo.name || '房源图片', type: photo.type || blob.type || 'image/jpeg',
        width: photo.width || null, height: photo.height || null, createdAt: Number(photo.createdAt || Date.now()),
        sortOrder: Number(photo.sortOrder || 0)
      });
      photosByRecord.set(String(photo.recordId), refs);
      progress.update(14 + ((index + 1) / photoCount) * 71, '正在导入图片', `已保存 ${index + 1} / ${data.photos.length} 张图片`);
    }
    const records = data.records.map(record => ({
      ...record,
      imageRefs: JSON.stringify((photosByRecord.get(String(record.id)) || []).sort(
        (a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0)
      ))
    }));
    progress.update(88, '正在保存看房记录', `正在写入 ${records.length} 条记录`);
    const existing = mode === 'merge' ? await window.NativeStore.getViewingRecords() : [];
    await window.NativeStore.saveViewingRecords(mode === 'merge' ? [...existing, ...records] : records);
    recordsSaved = true;
    if (mode === 'replace') {
      // 新图片和新记录均已落盘后，才清理旧图片；清理失败最多留下无引用文件，不会损坏备份或新记录。
      await deleteBrowserImages(oldImageIds).catch(error => console.warn('旧房源图片清理失败，将在后续清理。', error));
    }
    progress.update(97, '正在整理数据', '即将完成');
    return { records: records.length };
  } catch (error) {
    if (!recordsSaved) await deleteBrowserImages(importedImageIds).catch(() => {});
    throw error;
  }
}

async function restoreBackup(mode) {
  let selected;
  let progress;
  let zip;
  let written = [];
  try {
    progress = showImportProgress();
    progress.update(1, '请选择备份文件', '选择后将逐张导入图片，请保持应用在前台');
    selected = await chooseBackup(progress);
    if (!selected) { progress.close(); return; }
    if (mode === 'replace') {
      // 确认时先关闭进度层，同时确保取消也能通过 finally 清理原生缓存。
      progress.close();
      if (!(await confirmReplaceImport())) return;
      progress = showImportProgress();
    }
    progress.update(8, '正在读取备份目录', '正在检查备份文件');
    zip = selected.nativeSession ? null : await openBackupArchive(selected.file);
    progress.update(9, '正在校验备份', '正在检查备份内容');
    const manifestEntry = zip?.file('manifest.json');
    const dataEntry = zip?.file('data/data.json');
    if (!selected.nativeSession && (!manifestEntry || !dataEntry)) throw new Error('备份文件缺少必要数据');
    const manifest = selected.nativeSession
      ? JSON.parse(selected.manifest)
      : JSON.parse(await manifestEntry.async('text'));
    if (manifest.format !== FORMAT || manifest.version !== VERSION) throw new Error('不是可识别的完整备份文件');
    let data = selected.nativeSession
      ? JSON.parse(selected.data)
      : JSON.parse(await dataEntry.async('text'));
    if (!Array.isArray(data.records) || !Array.isArray(data.photos)) throw new Error('备份数据格式不正确');
    progress.update(12, '正在准备导入', `共 ${data.records.length} 条记录、${data.photos.length} 张图片`);
    if (mode === 'merge' || (!window.NativeStore.isNative() && mode === 'replace')) {
      data = await prepareIncrementalRecords(data);
      progress.update(14, mode === 'merge' ? '正在准备增量导入' : '正在准备覆盖导入', `共 ${data.records.length} 条记录、${data.photos.length} 张图片`);
    }

    if (!window.NativeStore.isNative()) {
      const result = await restoreBrowserBackup(data, zip, mode, progress);
      progress.complete(mode === 'merge' ? `已增量导入 ${result.records} 条看房记录` : `已恢复 ${result.records} 条看房记录`);
      setTimeout(() => location.reload(), 700);
      return;
    }

    const prefix = `viewings/restored-${Date.now()}`;
    const totalWrites = Math.max(data.photos.length * 2, 1);
    let completedWrites = 0;
    for (const photo of data.photos) {
      if (!photo?.id || !photo?.recordId || !validPath(photo.archiveOriginalPath) || !validPath(photo.archiveThumbnailPath)) {
        throw new Error('备份图片索引不正确');
      }
      const originalEntry = zip?.file(photo.archiveOriginalPath);
      const thumbnailEntry = zip?.file(photo.archiveThumbnailPath);
      if (!selected.nativeSession && (!originalEntry || !thumbnailEntry)) throw new Error('备份图片文件缺失');
      const base = `${prefix}/${photo.recordId}/${photo.id}`;
      photo.filePath = `${base}.original`;
      photo.thumbnailPath = `${base}.thumb.jpg`;
      written.push({ filePath: photo.filePath, thumbnailPath: photo.thumbnailPath });
      if (selected.nativeSession) {
        await BackupFile.extractBackupImage({
          sessionId: selected.nativeSession,
          originalArchivePath: photo.archiveOriginalPath,
          thumbnailArchivePath: photo.archiveThumbnailPath,
          originalPath: photo.filePath,
          thumbnailPath: photo.thumbnailPath
        });
      } else {
        await window.NativeStore.writePrivateFile(photo.filePath, await originalEntry.async('base64'));
        await window.NativeStore.writePrivateFile(photo.thumbnailPath, await thumbnailEntry.async('base64'));
      }
      completedWrites += 1;
      progress.update(14 + (completedWrites / totalWrites) * 74, '正在保存图片', `已保存 ${Math.ceil(completedWrites / 2)} / ${data.photos.length} 张图片`);
      completedWrites += 1;
      progress.update(14 + (completedWrites / totalWrites) * 74, '正在保存图片', `已保存 ${Math.ceil(completedWrites / 2)} / ${data.photos.length} 张图片`);
    }
    progress.update(90, '正在保存看房记录', `正在写入 ${data.records.length} 条记录`);
    const result = mode === 'merge'
      ? await window.NativeStore.mergeBackupData(data)
      : await window.NativeStore.restoreBackupData(data);
    progress.complete(mode === 'merge' ? `已增量导入 ${result.records} 条看房记录` : `已恢复 ${data.records.length} 条看房记录`);
  } catch (error) {
    await Promise.all(written.map(image => window.NativeStore.deleteViewingImage(image).catch(() => {})));
    if (progress) progress.finishExport('导入未完成', error.message || '请检查文件后重试', false);
    else throw error;
    return;
  } finally {
    await zip?.close().catch(() => {});
    if (selected?.nativeSession) await BackupFile.discardBackup({ sessionId: selected.nativeSession }).catch(() => {});
  }
  setTimeout(() => location.reload(), 700);
}

let exportInProgress = false;
async function exportBackup() {
  if (exportInProgress) return;
  exportInProgress = true;
  let progress;
  try {
    const mode = await chooseExportMode();
    if (!mode) return;
    const records = mode === 'full' ? null : await chooseRecordsForExport();
    if (mode !== 'full' && !records) return;
    progress = showImportProgress(true);
    progress.update(1, '正在读取看房记录', '图片较多时生成备份需要一些时间，请保持应用在前台');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const data = await backupRead(window.NativeStore.getBackupData(), '读取看房记录');
    progress.update(10, '正在整理备份数据', `共 ${records?.length ?? data.records.length} 条看房记录`);
    let backup = viewingsOnlyBackup(data);
    if (records) {
      const ids = new Set(records.map(record => String(record.id)));
      backup = viewingsOnlyBackup({
        ...data,
        records,
        photos: (data.photos || []).filter(photo => ids.has(String(photo.recordId)))
      });
    }
    await createBackup(backup, progress);
    const native = window.NativeStore.isNative();
    progress.finishExport(native ? '备份已导出' : '备份下载已开始', native && Capacitor.getPlatform() === 'android' ? '文件已保存到你刚才选择的位置' : '请在所选位置或下载列表中确认备份文件');
  } catch (error) {
    console.error(error);
    if (progress) progress.finishExport('导出未完成', error.message || '请重试', false);
    else toast(`导出失败：${error.message || '请重试'}`);
  } finally { exportInProgress = false; }
}

async function importBackup() {
  try {
    const mode = await chooseImportMode();
    if (!mode) return;
    await restoreBackup(mode);
  } catch (error) {
    console.error(error);
    toast(`导入失败：${error.message || '请选择正确的 ZIP 备份'}`);
  }
}

document.getElementById('backup')?.addEventListener('click', async event => {
  event.preventDefault();
  event.stopImmediatePropagation();
  event.currentTarget?.blur?.();
  const action = await chooseBackupAction();
  if (action === 'export') await exportBackup();
  if (action === 'import') await importBackup();
}, true);
