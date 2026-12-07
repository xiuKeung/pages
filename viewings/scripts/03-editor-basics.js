/* 模块 4：由原 index.html 内联脚本迁移。 */
(() => {
    const orientationLabel = document.getElementById('orientation')?.closest('label');
    if (orientationLabel?.firstChild?.nodeType === Node.TEXT_NODE) {
      orientationLabel.firstChild.nodeValue = '阳台朝向';
    }
    [
      ['pros', '优点（采光、楼层、户型、交通等）'],
      ['cons', '缺点 / 风险（噪音、学位、装修、产权等）'],
      ['notes', '个人备注（记录和家人讨论后的结论）']
    ].forEach(([id, title]) => {
      const input = document.getElementById(id);
      const label = input?.closest('label');
      if (label?.firstChild?.nodeType === Node.TEXT_NODE) label.firstChild.nodeValue = title;
      input?.removeAttribute('placeholder');
    });
    const totalFloorInput = document.getElementById('totalFloor');
    if (totalFloorInput?.tagName === 'INPUT') {
      const totalFloorSelect = document.createElement('select');
      totalFloorSelect.id = 'totalFloor';
      totalFloorSelect.name = 'totalFloor';
      totalFloorSelect.innerHTML = '<option value="">请选择</option>';
      for (let floor = 1; floor <= 40; floor += 1) {
        totalFloorSelect.add(new Option(`${floor}层`, floor));
      }
      totalFloorInput.replaceWith(totalFloorSelect);
    }
    const floorLabel = document.getElementById('floor')?.closest('label');
    const totalFloorLabel = document.getElementById('totalFloor')?.closest('label');
    if (!floorLabel || !totalFloorLabel || floorLabel.parentElement?.classList.contains('floor-row')) return;
    const row = document.createElement('div');
    row.className = 'floor-row';
    floorLabel.before(row);
    row.append(floorLabel, totalFloorLabel);
  })();

/* 模块 5：由原 index.html 内联脚本迁移。 */
(() => {
    const input = document.getElementById('community');
    const field = input?.closest('label');
    if (!input || !field) return;

    field.classList.add('community-field');
    input.removeAttribute('list');
    const panel = document.createElement('div');
    panel.className = 'community-suggestions';
    panel.hidden = true;
    field.append(panel);

    let officialNames = [];
    const refreshOfficialNames = data => {
      officialNames = [...new Set((data?.schools || []).flatMap(school => school.homes || []))].filter(Boolean);
    };
    refreshOfficialNames(globalThis.NanshanDistrictData);
    const normalize = value => String(value).replace(/[\s（）()]/g, '').toLowerCase();
    const names = () => [...new Set([
      ...officialNames,
      ...[...document.querySelectorAll('#communityHistory option')].map(option => option.value)
    ])];
    const hide = () => { panel.hidden = true; panel.replaceChildren(); };
    const show = () => {
      const query = normalize(input.value);
      if (!query) return hide();
      const matches = names()
        .filter(name => normalize(name).includes(query))
        .sort((a, b) => a.length - b.length || a.localeCompare(b, 'zh-CN'))
        .slice(0, 8);
      panel.replaceChildren(...matches.map(name => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'community-suggestion';
        button.textContent = name;
        button.addEventListener('pointerdown', event => {
          event.preventDefault();
          input.value = name;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          hide();
          input.focus();
        });
        return button;
      }));
      panel.hidden = matches.length === 0;
    };

    // 程序刷新学区时也会触发 input；只有用户正实际编辑该输入框才展示联想。
    input.addEventListener('input', () => {
      if (document.activeElement === input) show();
      else hide();
    });
    input.addEventListener('focus', show);
    input.addEventListener('blur', () => setTimeout(hide, 160));
    globalThis.SchoolDistrictDataReady?.then(refreshOfficialNames);
    window.addEventListener('schooldistrictdataupdated', event => refreshOfficialNames(event.detail));
  })();

/* 模块 6：由原 index.html 内联脚本迁移。 */
(() => {
    const community = document.getElementById('community');
    const form = document.getElementById('recordForm');
    const editor = document.getElementById('editor');
    if (!community || !form || !editor || !window.ViewingEditorOverlay) return;
    const openOverlay = options => window.ViewingEditorOverlay.open(options);
    const restoreEditorPosition = () => window.ViewingEditorOverlay.close();

    const communityLabel = community.closest('label');
    let previousField = communityLabel;
    const addSchoolField = (id, title) => {
      const label = document.createElement('label');
      label.className = 'auto-school-field';
      const input = document.createElement('input');
      input.id = id;
      input.name = id;
      input.placeholder = '未匹配';
      const inputWrap = document.createElement('span');
      inputWrap.className = 'school-input-wrap';
      const clear = document.createElement('button');
      clear.className = 'school-input-clear';
      clear.type = 'button';
      clear.setAttribute('aria-label', `清空${title.replace(/（.*$/, '')}`);
      clear.textContent = '×';
      clear.addEventListener('click', () => {
        input.value = '';
        input.title = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      });
      inputWrap.append(input, clear);
      label.append(inputWrap);
      const heading = document.createElement('span');
      heading.className = 'school-field-heading';
      const fieldTitle = document.createElement('span');
      fieldTitle.textContent = title;
      const actions = document.createElement('span');
      actions.className = 'school-field-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = '复制';
      const map = document.createElement('button');
      map.type = 'button';
      map.textContent = '地图';
      const shortTitle = title.replace(/（.*$/, '');
      copy.addEventListener('click', async () => {
        const value = input.value.trim();
        if (!value) return;
        await window.ViewingPlaceActions?.copy(value);
        window.ViewingPlaceActions?.notify(`${shortTitle}已复制`);
      });
      map.addEventListener('click', () => {
        const value = input.value.trim();
        if (value) void window.ViewingPlaceActions?.openMap(value);
      });
      actions.append(copy, map);
      heading.append(fieldTitle, actions);
      // input 保持在 DOM 中第一个，避免点击标题误触发复制按钮。
      label.append(heading);
      previousField.after(label);
      previousField = label;
      return input;
    };
    const primaryInput = addSchoolField('primarySchools', '小学（自动匹配，可修改）');
    const middleInput = addSchoolField('middleSchools', '中学（自动匹配，可修改）');
    const normalize = value => String(value || '').replace(/[\s（）()]/g, '').toLowerCase();
    let schools = [];
    let homes = [];
    const refreshDataset = data => {
      schools = data?.schools || [];
      homes = [...new Set(schools.flatMap(school => school.homes || []).filter(Boolean))];
    };
    refreshDataset(globalThis.NanshanDistrictData);

    const relatedHomes = query => {
      const key = normalize(query);
      if (key.length < 2) return [];
      const related = new Set(homes.filter(home => normalize(home).includes(key)));
      let changed = true;
      while (changed) {
        changed = false;
        for (const home of homes) {
          const homeKey = normalize(home);
          if ([...related].some(item => {
            const itemKey = normalize(item);
            return itemKey.length >= 4 && homeKey.length >= 4
              && (itemKey.includes(homeKey) || homeKey.includes(itemKey));
          }) && !related.has(home)) {
            related.add(home);
            changed = true;
          }
        }
      }
      return [...related];
    };
    const schoolNames = query => {
      const keys = new Set(relatedHomes(query).map(normalize));
      const grouped = { '小学': new Set(), '初中': new Set() };
      schools.forEach(school => {
        if (!grouped[school.level]) return;
        if ((school.homes || []).some(home => keys.has(normalize(home)))) grouped[school.level].add(school.name);
      });
      return {
        primary: [...grouped['小学']],
        middle: [...grouped['初中']]
      };
    };
    const updateSchools = () => {
      // 已有完整学校信息时，修改小区名称不覆盖当前记录的结果或手动填写内容。
      if (primaryInput.value.trim() && middleInput.value.trim()) {
        primaryInput.title = primaryInput.value;
        middleInput.title = middleInput.value;
        return {
          primary: primaryInput.value.split('、').filter(Boolean),
          middle: middleInput.value.split('、').filter(Boolean)
        };
      }
      const result = schoolNames(community.value);
      primaryInput.value = result.primary.join('、');
      middleInput.value = result.middle.join('、');
      primaryInput.title = primaryInput.value;
      middleInput.title = middleInput.value;
      return result;
    };
    const updateRecordCards = () => {
      const savedRecords = JSON.parse(window.NativeStore.viewingRecordsJson() || '[]');
      document.querySelectorAll('#records .record').forEach(card => {
        const name = card.querySelector('h2')?.textContent;
        const block = card.querySelector('.schools');
        if (!name || !block) return;
        const saved = savedRecords.find(record => String(record.id) === String(card.dataset.recordId));
        if (saved?.primarySchools || saved?.middleSchools) {
          block.textContent = `小学：${saved.primarySchools || '无数据'}\n中学：${saved.middleSchools || '无数据'}`;
          return;
        }
        const result = schoolNames(name);
        block.textContent = [
          result.primary.length ? `小学：${result.primary.join('、')}` : '',
          result.middle.length ? `中学：${result.middle.join('、')}` : ''
        ].filter(Boolean).join('\n') || '学区：未匹配官方数据';
      });
    };

    community.addEventListener('input', () => {
      updateSchools();
      window.ViewingEditorOverlay.updateHeading();
    });
    const restoreSavedSchools = () => {
      const id = document.getElementById('recordId')?.value;
      const saved = JSON.parse(window.NativeStore.viewingRecordsJson() || '[]')
        .find(record => String(record.id) === String(id));
      if (!saved) return updateSchools();
      const matched = schoolNames(community.value);
      primaryInput.value = saved.primarySchools || matched.primary.join('、');
      middleInput.value = saved.middleSchools || matched.middle.join('、');
    };
    document.addEventListener('click', event => {
      if (event.target.closest('#add')) {
        setTimeout(() => {
          primaryInput.value = '';
          middleInput.value = '';
          delete editor.dataset.returnRecordId;
        }, 0);
      }
      const editButton = event.target.closest('[data-edit]');
      if (editButton) {
        setTimeout(() => {
          restoreSavedSchools();
          openOverlay({ title: '编辑房源' });
        }, 0);
      }
    });
    window.addEventListener('viewing:close-editor', () => {
      restoreEditorPosition();
    });
    document.getElementById('editorOverlayBack')?.addEventListener('click', () => {
      const currentCommunity = community.value.trim();
      if (currentCommunity) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      else window.dispatchEvent(new Event('viewing:close-editor'));
    });
    document.addEventListener('pointerdown', event => {
      if (event.target.closest('.community-suggestion')) setTimeout(updateSchools, 0);
    });
    new MutationObserver(updateRecordCards).observe(document.getElementById('records'), { childList: true });
    globalThis.SchoolDistrictDataReady?.then(data => {
      refreshDataset(data);
      updateRecordCards();
    });
    window.addEventListener('schooldistrictdataupdated', event => {
      refreshDataset(event.detail);
      updateRecordCards();
    });
    updateSchools();
    updateRecordCards();
  })();

/* 模块 7：由原 index.html 内联脚本迁移。 */
(() => {
    const form = document.getElementById('recordForm');
    const targetPrice = document.getElementById('targetPrice');
    if (!form || !targetPrice) return;
    const priorityLabel = document.getElementById('priority')?.closest('label');
    const viewedAtLabel = document.getElementById('viewedAt')?.closest('label');
    if (priorityLabel && viewedAtLabel) {
      viewedAtLabel.classList.add('priority-date-field');
      priorityLabel.after(viewedAtLabel);
    }

    let previousField = targetPrice.closest('label');
    const addInputField = (id, title, attributes = {}) => {
      const label = document.createElement('label');
      label.textContent = title;
      const input = document.createElement('input');
      input.id = id;
      input.name = id;
      Object.entries(attributes).forEach(([key, value]) => input.setAttribute(key, value));
      label.append(input);
      previousField.after(label);
      previousField = label;
      return input;
    };
    const downPaymentRate = addInputField('downPaymentRate', '首付比例（%）', {
      type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.1', value: '30'
    });
    const commercialRate = addInputField('commercialRate', '商贷年利率（%）', {
      type: 'number', inputmode: 'decimal', min: '0', max: '30', step: '0.01', value: '3.05'
    });
    const loanInputRow = document.createElement('div');
    loanInputRow.className = 'loan-input-row';
    const targetPriceLabel = targetPrice.closest('label');
    targetPriceLabel.before(loanInputRow);
    loanInputRow.append(targetPriceLabel, downPaymentRate.closest('label'), commercialRate.closest('label'));
    previousField = loanInputRow;
    const loanYearsLabel = document.createElement('label');
    loanYearsLabel.textContent = '贷款年限';
    const loanYears = document.createElement('select');
    loanYears.id = 'loanYears';
    loanYears.name = 'loanYears';
    for (let year = 1; year <= 40; year += 1) loanYears.add(new Option(`${year}年`, year));
    loanYears.value = '30';
    loanYearsLabel.append(loanYears);
    loanInputRow.replaceChildren(
      targetPriceLabel,
      loanYearsLabel,
      downPaymentRate.closest('label'),
      commercialRate.closest('label')
    );
    previousField = loanInputRow;

    const preview = document.createElement('p');
    preview.className = 'loan-preview';
    previousField.after(preview);
    const format = value => new Intl.NumberFormat('zh-CN', {
      maximumFractionDigits: 0
    }).format(Math.round(value));
    const calculate = () => {
      const plan = window.calculateViewingLoan({
        targetPrice: targetPrice.value,
        downPaymentRate: downPaymentRate.value,
        commercialRate: commercialRate.value,
        loanYears: loanYears.value
      });
      if (!plan) {
        preview.textContent = '填写报价后，自动计算月供。';
        return;
      }
      preview.innerHTML = `预计首付 <strong>${format(plan.downPaymentAmount)} 元</strong>；预计贷款 <strong>${format(plan.loan)} 元</strong><br>等额本息：月供 <strong>${format(plan.equalPayment)} 元</strong><br>等额本金：首月月供 <strong>${format(plan.firstPrincipalPayment)} 元</strong>，末月约 ${format(plan.lastPrincipalPayment)} 元（逐月递减）`;
    };
    const setPlan = plan => {
      const defaults = !plan ? window.ViewingLoanDefaults?.read() : null;
      downPaymentRate.value = plan?.downPaymentRate ?? defaults?.downPaymentRate ?? '30';
      commercialRate.value = plan?.commercialRate ?? defaults?.commercialRate ?? '3.05';
      loanYears.value = plan?.loanYears ?? defaults?.loanYears ?? '30';
      calculate();
    };
    const currentRecord = () => {
      const id = document.getElementById('recordId')?.value;
      return JSON.parse(window.NativeStore.viewingRecordsJson() || '[]')
        .find(record => String(record.id) === String(id));
    };
    [targetPrice, downPaymentRate, commercialRate].forEach(input => input.addEventListener('input', calculate));
    loanYears.addEventListener('change', calculate);
    document.addEventListener('click', event => {
      if (event.target.closest('#add')) setTimeout(() => setPlan(), 0);
      if (event.target.closest('[data-edit]')) {
        setTimeout(() => setPlan(currentRecord()), 0);
      }
    });
    setPlan();
  })();

/* 模块 8：由原 index.html 内联脚本迁移。 */
(() => {
    const form = document.getElementById('recordForm');
    const editor = document.getElementById('editor');
    const status = document.createElement('p');
    const storageKey = 'shenzhen-viewing-records-v1';
    if (!form || !editor) return;
    status.className = 'autosave-status';
    status.setAttribute('aria-live', 'polite');
    form.querySelector('.form-actions')?.before(status);

    let timer;
    let saveRevision = 0;
    let scheduledRevision = 0;
    const formatTime = value => new Date(value).toLocaleTimeString('zh-CN', {
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    });
    const activeSaves = new Set();
    const performSave = async (revision) => {
      clearTimeout(timer);
      timer = undefined;
      if (editor.classList.contains('hidden')) return;
      const data = Object.fromEntries(new FormData(form));
      if (!String(data.community || '').trim()) {
        status.textContent = '填写小区名称后自动保存';
        return;
      }
      const now = Date.now();
      try {
        const records = JSON.parse(window.NativeStore.viewingRecordsJson() || '[]');
        if (!data.recordId) data.recordId = String(now);
        const index = records.findIndex(record => String(record.id) === String(data.recordId));
        const record = { ...data, id: data.recordId, updatedAt: now };
        delete record.recordId;
        record.createdAt = index >= 0
          ? (records[index].createdAt || records[index].updatedAt || now)
          : now;
        if (index >= 0) records[index] = record;
        else records.push(record);
        await window.NativeStore.saveViewingRecords(records);
        document.getElementById('recordId').value = record.id;
        if (revision === saveRevision) status.textContent = `已自动保存 · ${formatTime(now)}`;
        return true;
      } catch (_) {
        if (revision === saveRevision) status.textContent = '自动保存失败，请继续编辑或稍后重试';
        return false;
      }
    };
    const saveDraft = (revision = ++saveRevision) => {
      const task = performSave(revision);
      activeSaves.add(task);
      void task.finally(() => activeSaves.delete(task));
      return task;
    };
    window.ViewingAutosave = {
      async flush() {
        clearTimeout(timer);
        timer = undefined;
        await Promise.all([...activeSaves]);
        return saveDraft();
      }
    };
    const scheduleSave = () => {
      if (editor.classList.contains('hidden')) return;
      status.textContent = '正在自动保存…';
      clearTimeout(timer);
      const revision = ++saveRevision;
      scheduledRevision = revision;
      timer = setTimeout(() => { void saveDraft(revision); }, 650);
    };
    const flushPendingSave = () => {
      if (!timer) return;
      clearTimeout(timer);
      timer = undefined;
      void saveDraft(scheduledRevision);
    };

    form.addEventListener('input', scheduleSave);
    form.addEventListener('change', scheduleSave);
    // 切后台或离页时立即发起尚未执行的最后一次保存；原生系统强制终止进程时
    // 仍无法保证异步写入完成，但可显著缩小最后一次输入丢失的窗口。
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushPendingSave(); });
    window.addEventListener('pagehide', flushPendingSave);
    document.addEventListener('click', event => {
      if (event.target.closest('#add, [data-edit]')) {
        setTimeout(() => { status.textContent = '编辑内容将自动保存'; }, 0);
      }
    });
  })();

/* 模块 9：由原 index.html 内联脚本迁移。 */
(() => {
    const editor = document.getElementById('editor');
    const form = document.getElementById('recordForm');
    if (!editor || !form) return;
    const setValue = (id, value) => {
      const field = document.getElementById(id);
      if (field) field.value = value ?? '';
    };
    document.addEventListener('click', event => {
      if (event.target.closest('#add')) {
        const recordsNode = document.getElementById('records');
        recordsNode?.classList.add('is-editing-active');
        document.querySelectorAll('#records .record').forEach(card => {
          card.classList.remove('is-editing');
          card.classList.add('is-muted');
        });
        // 新增按钮仍会继续触发核心表单初始化；在该初始化完成后强制走同一个
        // 独立编辑层。这样即使旧的 onclick 初始化顺序受其他模块影响，也不会
        // 退回成“列表置灰但编辑器留在列表里”的状态。
        setTimeout(() => {
          const overlay = window.ViewingEditorOverlay;
          if (!overlay) return;
          if (editor.classList.contains('hidden')) {
            form.reset();
            setValue('recordId', '');
            setValue('priority', 'normal');
            setValue('viewedAt', new Date().toISOString().slice(0, 10));
            document.getElementById('editorTitle').textContent = '新增房源';
            delete editor.dataset.returnRecordId;
          }
          overlay.open({ title: '新增房源' });
        }, 0);
        return;
      }
      const button = event.target.closest('[data-edit]');
      if (!button) return;
      event.preventDefault();
      event.stopImmediatePropagation();

      const records = JSON.parse(window.NativeStore.viewingRecordsJson() || '[]');
      const record = records.find(item => String(item.id) === String(button.dataset.edit));
      if (!record) return;
      [
        'recordId', 'community', 'priority', 'totalPrice', 'area', 'layout',
        'orientation', 'floor', 'totalFloor', 'builtYear', 'targetPrice',
        'viewedAt', 'building', 'sourceLink', 'pros', 'cons', 'notes',
        'downPaymentRate', 'commercialRate', 'loanYears'
      ].forEach(id => setValue(id, id === 'recordId' ? record.id : record[id]));

      editor.classList.remove('hidden');
      document.getElementById('editorTitle').textContent = '编辑房源';
      const suggestionPanel = document.querySelector('.community-suggestions');
      if (suggestionPanel) {
        suggestionPanel.hidden = true;
        suggestionPanel.replaceChildren();
      }
      const recordCard = button.closest('.record');
      editor.dataset.returnRecordId = String(record.id);
      document.getElementById('records')?.classList.add('is-editing-active');
      document.querySelectorAll('#records .record').forEach(card => {
        card.classList.toggle('is-editing', card === recordCard);
        card.classList.toggle('is-muted', card !== recordCard);
      });
      // 这里是捕获阶段的点击处理，会阻止后续普通点击处理器；必须直接打开
      // 独立编辑层，不能再把编辑器插回列表卡片下方。
      window.ViewingEditorOverlay?.open({ title: '编辑房源' });
      // 学区关联和月供预览需要遍历较多数据；先让详情框完成一次绘制，
      // 避免 Android WebView 在点击“查看”时主线程卡顿。
      requestAnimationFrame(() => requestAnimationFrame(() => {
        document.getElementById('community')?.dispatchEvent(new Event('input', { bubbles: true }));
        if (record.primarySchools) setValue('primarySchools', record.primarySchools);
        if (record.middleSchools) setValue('middleSchools', record.middleSchools);
        document.getElementById('targetPrice')?.dispatchEvent(new Event('input', { bubbles: true }));
      }));
    }, true);
  })();
