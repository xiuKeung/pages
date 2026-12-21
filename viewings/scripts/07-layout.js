/* 模块 25：由原 index.html 内联脚本迁移。 */
(() => {
    const form = document.getElementById('recordForm');
    const dateRow = form?.querySelector('.date-priority-row');
    const propertyRow = form?.querySelector('.property-row');
    const loanRow = form?.querySelector('.loan-input-row');
    const preview = form?.querySelector('.loan-preview');
    if (!form || !dateRow || !propertyRow || !loanRow || !preview || form.querySelector('.editor-fold')) return;

    const section = document.createElement('details');
    section.className = 'editor-fold';
    section.open = true;
    const summary = document.createElement('summary');
    summary.textContent = '看房与贷款信息';
    const content = document.createElement('div');
    content.className = 'editor-fold-content';
    section.append(summary, content);
    dateRow.before(section);

    const fieldRows = [...form.querySelectorAll('.field-pair-row')]
      .filter(row => row !== propertyRow);
    [dateRow, propertyRow, ...fieldRows, loanRow, preview].forEach(item => content.append(item));
  })();

/* 模块 26：由原 index.html 内联脚本迁移。 */
(() => {
    const form = document.getElementById('recordForm');
    const layoutRow = document.getElementById('layout')?.closest('.field-pair-row');
    const builtYearRow = document.getElementById('builtYear')?.closest('.field-pair-row');
    const builtYearLabel = document.getElementById('builtYear')?.closest('label');
    const buildingLabel = document.getElementById('building')?.closest('label');
    const notesLabel = document.getElementById('notes')?.closest('label');
    if (!form || !layoutRow || !builtYearRow || !builtYearLabel || !buildingLabel || !notesLabel || document.getElementById('elevatorRatio')) return;

    const createField = (title, id, placeholder, className = '') => {
      const label = document.createElement('label');
      label.className = className;
      label.textContent = title;
      const input = document.createElement('input');
      input.id = id;
      input.name = id;
      input.type = 'text';
      input.placeholder = placeholder;
      label.append(input);
      return label;
    };
    const createElevatorRatioField = () => {
      const field = document.createElement('fieldset');
      field.className = 'elevator-ratio-field';
      field.innerHTML = '<legend>梯户比</legend><div class="elevator-ratio-options"></div><input id="elevatorRatio" name="elevatorRatio" type="hidden"><small hidden></small>';
      const options = field.querySelector('.elevator-ratio-options');
      const stored = field.querySelector('#elevatorRatio');
      const legacy = field.querySelector('small');

      const createCount = (unit, min, max, description) => {
        const select = document.createElement('select');
        select.setAttribute('aria-label', description);
        select.add(new Option(description, ''));
        for (let number = min; number <= max; number++) {
          select.add(new Option(number + unit, String(number)));
        }
        select.add(new Option('手填', 'custom'));
        const input = document.createElement('input');
        input.type = 'number';
        input.inputMode = 'numeric';
        input.min = min;
        input.step = '1';
        input.placeholder = description;
        input.setAttribute('aria-label', '手填' + description);
        const wrapper = document.createElement('div');
        wrapper.append(select, input);
        options.append(wrapper);
        const useCustom = () => {
          input.hidden = select.value !== 'custom';
          input.disabled = input.hidden;
        };
        const set = value => {
          input.value = '';
          if (value && !Array.from(select.options).some(option => option.value === value)) {
            select.value = 'custom';
            input.value = value;
          } else {
            select.value = value;
          }
          useCustom();
        };
        select.addEventListener('change', useCustom);
        return { select, input, set, value: () => input.hidden ? select.value : input.value };
      };
      const lifts = createCount('梯', 0, 12, '梯数');
      const households = createCount('户', 1, 30, '户数');
      const controls = [lifts.select, lifts.input, households.select, households.input];
      const sync = () => {
        const x = lifts.value(), y = households.value();
        const started = Boolean(lifts.select.value || households.select.value);
        for (const { select, input } of [lifts, households]) {
          select.required = started;
          input.required = !input.hidden;
        }
        if (started && controls.some(control => !control.validity.valid)) return;
        stored.value = started ? x + '梯' + y + '户' : '';
        legacy.hidden = true;
      };
      field.addEventListener('input', sync);
      field.addEventListener('change', sync);
      form.addEventListener('submit', event => {
        const invalid = controls.find(control => !control.validity.valid);
        if (!invalid) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        invalid.reportValidity();
      }, true);
      const setRatio = value => {
        const counts = String(value).trim().match(/^(\d+)\s*梯\s*([1-9]\d*)\s*户$/);
        lifts.set(counts ? String(Number(counts[1])) : '');
        households.set(counts ? counts[2] : '');
        // 保留无法拆成数字的旧记录，直到用户选择新的梯户比。
        sync();
        stored.value = value;
        legacy.textContent = '原记录：' + value;
        legacy.hidden = !value || !!counts;
      };
      setRatio('');
      return { field, setRatio };
    };
    const parkingStatus = createField('车位情况', 'parkingStatus', '如：固定车位 / 无车位');
    const parkingFee = createField('车位费用', 'parkingFee', '如：600 元/月');
    const buildingParkingRow = document.createElement('div');
    buildingParkingRow.className = 'field-pair-row parking-row';
    buildingLabel.classList.remove('building-field');
    buildingParkingRow.append(buildingLabel, parkingFee);
    builtYearRow.replaceChildren(builtYearLabel, parkingStatus);
    builtYearRow.after(buildingParkingRow);

    const elevatorRow = document.createElement('div');
    elevatorRow.className = 'field-pair-row elevator-row';
    const elevatorRatio = createElevatorRatioField();
    elevatorRow.append(elevatorRatio.field);
    layoutRow.after(elevatorRow);

    const landmark = document.createElement('label');
    landmark.className = 'wide';
    landmark.textContent = '附近地标';
    const landmarkInput = document.createElement('textarea');
    landmarkInput.id = 'nearbyLandmark';
    landmarkInput.name = 'nearbyLandmark';
    landmark.append(landmarkInput);
    notesLabel.before(landmark);

    const fields = ['parkingStatus', 'parkingFee', 'nearbyLandmark'];
    const restore = () => {
      const id = document.getElementById('recordId')?.value;
      if (!id) return;
      const record = JSON.parse(window.NativeStore.viewingRecordsJson() || '[]')
        .find(item => String(item.id) === String(id));
      elevatorRatio.setRatio(record?.elevatorRatio || '');
      fields.forEach(field => {
        const input = document.getElementById(field);
        const value = record?.[field] || '';
        input.value = value;
      });
    };
    new MutationObserver(() => {
      if (!document.getElementById('editor')?.classList.contains('hidden')) restore();
    }).observe(document.getElementById('editor'), { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('click', event => {
      if (event.target.closest('#add')) {
        setTimeout(() => {
          elevatorRatio.setRatio('');
          fields.forEach(field => { document.getElementById(field).value = ''; });
        }, 0);
      }
    }, true);
  })();
