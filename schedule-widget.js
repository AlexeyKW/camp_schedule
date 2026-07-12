/**
 * Camp Schedule Widget — встраиваемый элемент расписания мероприятий.
 *
 * Использование:
 *   CampSchedule.init('#container', { mode: 'view' });
 *   CampSchedule.init('#container', { mode: 'admin', days: 5 });
 *   CampSchedule.init('#container', { mode: 'admin', dataUrl: '/api/schedule' });
 */
(function (global) {
  'use strict';

  var CATEGORIES = {
    sport:       { label: 'Спорт',                cssClass: 'sport' },
    excursion:   { label: 'Экскурсия',            cssClass: 'excursion' },
    food:        { label: 'Еда',                  cssClass: 'food' },
    education:   { label: 'Образовательная часть', cssClass: 'education' },
    interactive: { label: 'Интерактив',           cssClass: 'interactive' }
  };

  var DEFAULT_DAYS = [
    { name: 'Понедельник', date: '' },
    { name: 'Вторник',     date: '' },
    { name: 'Среда',       date: '' },
    { name: 'Четверг',     date: '' }
  ];

  var START_HOUR = 8;
  var END_HOUR = 23;
  var SNAP_MINUTES = 15;
  var HOUR_HEIGHT = 56;
  var EXPANDED_HOUR_RANGES = [
    { from: START_HOUR, to: 11, multiplier: 3 },
    { from: 17, to: END_HOUR, multiplier: 2 }
  ];

  function uid() {
    return 'ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function timeToMinutes(t) {
    var p = t.split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }

  function minutesToTime(m) {
    var h = Math.floor(m / 60);
    var min = m % 60;
    return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
  }

  function snapMinutes(m) {
    return Math.round(m / SNAP_MINUTES) * SNAP_MINUTES;
  }

  function getHourHeightMultiplier(hour) {
    for (var i = 0; i < EXPANDED_HOUR_RANGES.length; i++) {
      var range = EXPANDED_HOUR_RANGES[i];
      if (hour >= range.from && hour < range.to) {
        return range.multiplier || 2;
      }
    }
    return 1;
  }

  function getHourHeight(hour) {
    return HOUR_HEIGHT * getHourHeightMultiplier(hour);
  }

  function hourStartY(hour) {
    var y = 0;
    for (var h = START_HOUR; h < hour; h++) {
      y += getHourHeight(h);
    }
    return y;
  }

  function getTotalGridHeight() {
    var total = 0;
    for (var h = START_HOUR; h < END_HOUR; h++) {
      total += getHourHeight(h);
    }
    return total;
  }

  function minutesFromGridStartToY(minFromGridStart) {
    var hour = START_HOUR + Math.floor(minFromGridStart / 60);
    var minInHour = minFromGridStart % 60;
    return hourStartY(hour) + (minInHour / 60) * getHourHeight(hour);
  }

  function yToMinutesFromGridStart(y) {
    var remaining = y;
    for (var h = START_HOUR; h < END_HOUR; h++) {
      var hourHeight = getHourHeight(h);
      if (remaining <= hourHeight) {
        return (h - START_HOUR) * 60 + (remaining / hourHeight) * 60;
      }
      remaining -= hourHeight;
    }
    return (END_HOUR - START_HOUR) * 60;
  }

  function minutesRangeToHeight(startMin, endMin) {
    return minutesFromGridStartToY(endMin) - minutesFromGridStartToY(startMin);
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  function escapeHtml(str) {
    var d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  /* ─── CampSchedule class ─── */

  function CampSchedule(container, options) {
    this.container = typeof container === 'string'
      ? document.querySelector(container)
      : container;

    if (!this.container) throw new Error('CampSchedule: контейнер не найден');

    options = options || {};
    this.mode = options.mode === 'admin' ? 'admin' : 'view';
    this.storageKey = options.storageKey || 'camp_schedule_data';
    this.dataUrl = options.dataUrl || null;
    this.initialData = options.initialData || null;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this._saveTimer = null;
    this._statusEl = null;

    var dayCount = clamp(options.days || 4, 4, 6);

    if (options.data) {
      this.data = JSON.parse(JSON.stringify(options.data));
      this._normalizeDayCount(dayCount);
      this._render();
    } else if (this.dataUrl) {
      this.data = this._defaultData(dayCount);
      this._showLoading();
      this._loadFromServer(dayCount);
    } else {
      this.data = this._load();
      if (!this.data) {
        this.data = this.initialData
          ? JSON.parse(JSON.stringify(this.initialData))
          : this._defaultData(dayCount);
      }
      this._normalizeDayCount(dayCount);
      this._render();
    }

    this._dragState = null;
  }

  CampSchedule.prototype._normalizeDayCount = function (dayCount) {
    if (this.data.days.length < dayCount) {
      while (this.data.days.length < dayCount) {
        var n = this.data.days.length;
        this.data.days.push({ name: 'День ' + (n + 1), date: '' });
      }
    } else if (this.data.days.length > dayCount) {
      this.data.days = this.data.days.slice(0, dayCount);
      this.data.events = this.data.events.filter(function (ev) {
        return ev.dayIndex < dayCount;
      });
    }
  };

  CampSchedule.prototype._showLoading = function () {
    this.container.innerHTML = '<div class="camp-schedule camp-schedule--loading">Загрузка расписания…</div>';
  };

  CampSchedule.prototype._showError = function (message) {
    this.container.innerHTML = '<div class="camp-schedule camp-schedule--error">' +
      escapeHtml(message) + '</div>';
  };

  CampSchedule.prototype._loadFromServer = function (dayCount) {
    var self = this;
    fetch(this.dataUrl, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('Не удалось загрузить расписание (' + res.status + ')');
        return res.json();
      })
      .then(function (data) {
        if (!data.days || !data.events) throw new Error('Неверный формат данных на сервере');
        self.data = data;
        self._normalizeDayCount(dayCount);
        self._render();
      })
      .catch(function (err) {
        if (self.initialData) {
          self.data = JSON.parse(JSON.stringify(self.initialData));
          self._normalizeDayCount(dayCount);
          self._render();
          self._updateSaveStatus('error', 'Сервер недоступен, показаны локальные данные');
        } else {
          self._showError(err.message || 'Ошибка загрузки');
        }
      });
  };

  CampSchedule.prototype._saveToServer = function () {
    var self = this;
    this._updateSaveStatus('saving', 'Сохранение…');

    fetch(this.dataUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(this.data)
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Ошибка сохранения (' + res.status + ')');
        self._updateSaveStatus('saved', 'Сохранено в файл');
      })
      .catch(function (err) {
        self._updateSaveStatus('error', err.message || 'Ошибка сохранения');
      });
  };

  CampSchedule.prototype._updateSaveStatus = function (state, message) {
    if (!this._statusEl) return;
    this._statusEl.className = 'camp-schedule__save-status camp-schedule__save-status--' + state;
    this._statusEl.textContent = message;
  };

  CampSchedule.prototype._defaultData = function (dayCount) {
    var days = DEFAULT_DAYS.slice(0, dayCount);
    if (dayCount > 4) {
      for (var i = 4; i < dayCount; i++) {
        days.push({ name: 'День ' + (i + 1), date: '' });
      }
    }
    return { days: days, events: [] };
  };

  CampSchedule.prototype._load = function () {
    try {
      var raw = localStorage.getItem(this.storageKey);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    return null;
  };

  CampSchedule.prototype._save = function () {
    if (this.dataUrl) {
      var self = this;
      if (this._saveTimer) clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(function () {
        self._saveToServer();
      }, 400);
    } else {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(this.data));
      } catch (e) { /* ignore */ }
    }
    if (this.onChange) this.onChange(this.data);
  };

  CampSchedule.prototype.getData = function () {
    return JSON.parse(JSON.stringify(this.data));
  };

  CampSchedule.prototype.setData = function (data) {
    this.data = data;
    this._save();
    this._render();
  };

  CampSchedule.prototype.exportJSON = function () {
    return JSON.stringify(this.data, null, 2);
  };

  CampSchedule.prototype.importJSON = function (json) {
    var data = typeof json === 'string' ? JSON.parse(json) : json;
    if (!data.days || !data.events) throw new Error('Неверный формат данных');
    this.data = data;
    this._save();
    this._render();
  };

  CampSchedule.prototype.resetData = function () {
    if (!this.dataUrl) {
      try {
        localStorage.removeItem(this.storageKey);
      } catch (e) { /* ignore */ }
    }
    var dayCount = this.data.days.length;
    this.data = this.initialData
      ? JSON.parse(JSON.stringify(this.initialData))
      : this._defaultData(dayCount);
    this._save();
    this._render();
  };

  CampSchedule.prototype.updateDays = function (days) {
    this.data.days = days.map(function (d) {
      return { name: d.name || '', date: d.date || '' };
    });
    this._save();
    this._render();
  };

  /* ─── Render ─── */

  CampSchedule.prototype._render = function () {
    var self = this;
    var root = el('div', 'camp-schedule');
    root.appendChild(this._buildToolbar());
    root.appendChild(this._buildLegend());
    root.appendChild(this._buildGrid());

    this.container.innerHTML = '';
    this.container.appendChild(root);
    this._root = root;

    if (this.mode === 'admin') {
      this._bindAdminEvents();
    }
  };

  CampSchedule.prototype._buildToolbar = function () {
    var self = this;
    var bar = el('div', 'camp-schedule__toolbar');

    var title = el('span', 'camp-schedule__toolbar-title', 'Расписание мероприятий');
    bar.appendChild(title);

    var badgeCls = this.mode === 'admin'
      ? 'camp-schedule__badge camp-schedule__badge--admin'
      : 'camp-schedule__badge camp-schedule__badge--view';
    var badgeText = this.mode === 'admin' ? 'Режим редактирования' : 'Просмотр';
    bar.appendChild(el('span', badgeCls, badgeText));

    if (this.dataUrl) {
      this._statusEl = el('span', 'camp-schedule__save-status', '');
      bar.appendChild(this._statusEl);
    }

    var exportPngBtn = el('button', 'camp-schedule__btn', 'Сохранить PNG');
    exportPngBtn.addEventListener('click', function () {
      self._downloadPNG(exportPngBtn);
    });
    bar.appendChild(exportPngBtn);

    var exportPdfBtn = el('button', 'camp-schedule__btn', 'Сохранить PDF');
    exportPdfBtn.addEventListener('click', function () {
      self._downloadPDF(exportPdfBtn);
    });
    bar.appendChild(exportPdfBtn);

    if (this.mode === 'admin') {
      var exportBtn = el('button', 'camp-schedule__btn', 'Экспорт JSON');
      exportBtn.addEventListener('click', function () {
        self._downloadJSON();
      });
      bar.appendChild(exportBtn);

      var importBtn = el('button', 'camp-schedule__btn', 'Импорт JSON');
      importBtn.addEventListener('click', function () {
        self._triggerImport();
      });
      bar.appendChild(importBtn);

      var resetBtn = el('button', 'camp-schedule__btn camp-schedule__btn--danger', 'Сбросить');
      resetBtn.addEventListener('click', function () {
        if (confirm('Сбросить все данные к начальным значениям?')) {
          self.resetData();
        }
      });
      bar.appendChild(resetBtn);

      if (this.data.days.length < 6) {
        var addDayBtn = el('button', 'camp-schedule__btn camp-schedule__btn--primary', '+ День');
        addDayBtn.addEventListener('click', function () {
          if (self.data.days.length < 6) {
            var n = self.data.days.length;
            self.data.days.push({ name: 'День ' + (n + 1), date: '' });
            self._save();
            self._render();
          }
        });
        bar.appendChild(addDayBtn);
      }

      if (this.data.days.length > 4) {
        var removeDayBtn = el('button', 'camp-schedule__btn camp-schedule__btn--danger', '− День');
        removeDayBtn.addEventListener('click', function () {
          if (self.data.days.length > 4) {
            var idx = self.data.days.length - 1;
            self.data.days.pop();
            self.data.events = self.data.events.filter(function (ev) {
              return ev.dayIndex !== idx;
            });
            self.data.events.forEach(function (ev) {
              if (ev.dayIndex > idx) ev.dayIndex--;
            });
            self._save();
            self._render();
          }
        });
        bar.appendChild(removeDayBtn);
      }
    }

    return bar;
  };

  CampSchedule.prototype._buildLegend = function () {
    var legend = el('div', 'camp-schedule__legend');
    Object.keys(CATEGORIES).forEach(function (key) {
      var cat = CATEGORIES[key];
      var item = el('div', 'camp-schedule__legend-item');
      var dot = el('span', 'camp-schedule__legend-dot');
      dot.style.background = 'var(--cs-cat-' + cat.cssClass + ')';
      item.appendChild(dot);
      item.appendChild(document.createTextNode(cat.label));
      legend.appendChild(item);
    });
    return legend;
  };

  CampSchedule.prototype._buildGrid = function () {
    var self = this;
    var wrap = el('div', 'camp-schedule__grid-wrap');
    var grid = el('div', 'camp-schedule__grid');

    var colCount = this.data.days.length + 1;
    grid.style.gridTemplateColumns = 'var(--cs-time-width) repeat(' + this.data.days.length + ', 1fr)';

    /* Header */
    var header = el('div', 'camp-schedule__header');
    header.appendChild(el('div', 'camp-schedule__time-corner'));

    this.data.days.forEach(function (day, i) {
      var dh = el('div', 'camp-schedule__day-header' +
        (self.mode === 'admin' ? ' camp-schedule__day-header--editable' : ''));
      var nameEl = el('div', 'camp-schedule__day-name', escapeHtml(day.name));
      dh.appendChild(nameEl);

      var dateText = day.date || (self.mode === 'admin' ? 'Добавить дату' : '');
      if (dateText || self.mode === 'admin') {
        var dateEl = el('div', 'camp-schedule__day-date' +
          (!day.date && self.mode === 'admin' ? ' camp-schedule__day-date--placeholder' : ''),
          escapeHtml(dateText));
        dh.appendChild(dateEl);
      }

      if (self.mode === 'admin') {
        nameEl.addEventListener('click', function () {
          self._editDayField(i, 'name', nameEl);
        });
        var dateElRef = dh.querySelector('.camp-schedule__day-date');
        if (dateElRef) {
          dateElRef.addEventListener('click', function () {
            self._editDayField(i, 'date', dateElRef);
          });
        }
      }

      header.appendChild(dh);
    });
    grid.appendChild(header);

    /* Body */
    var body = el('div', 'camp-schedule__body');

    var timeCol = el('div', 'camp-schedule__time-col');
    for (var h = START_HOUR; h < END_HOUR; h++) {
      var label = el('div', 'camp-schedule__time-label', String(h).padStart(2, '0') + ':00');
      label.style.height = getHourHeight(h) + 'px';
      timeCol.appendChild(label);
    }
    body.appendChild(timeCol);

    var gridHeight = getTotalGridHeight();

    this.data.days.forEach(function (day, dayIndex) {
      var col = el('div', 'camp-schedule__day-col' +
        (self.mode === 'admin' ? ' camp-schedule__day-col--admin' : ''));
      col.dataset.dayIndex = dayIndex;
      col.style.height = gridHeight + 'px';

      for (var hr = START_HOUR; hr < END_HOUR; hr++) {
        var line = el('div', 'camp-schedule__hour-line');
        line.style.height = getHourHeight(hr) + 'px';
        line.appendChild(el('div', 'camp-schedule__hour-line--half'));
        col.appendChild(line);
      }

      var dayEvents = self.data.events
        .filter(function (ev) { return ev.dayIndex === dayIndex; })
        .sort(function (a, b) {
          var aExc = a.category === 'excursion' ? 0 : 1;
          var bExc = b.category === 'excursion' ? 0 : 1;
          if (aExc !== bExc) return aExc - bExc;
          return timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
        });

      dayEvents.forEach(function (ev) {
        col.appendChild(self._buildEventEl(ev));
      });

      body.appendChild(col);
    });

    grid.appendChild(body);
    wrap.appendChild(grid);

    if (this.mode === 'admin' && this.data.events.length === 0) {
      var hint = el('div', 'camp-schedule__empty-hint',
        'Кликните на сетку, чтобы добавить мероприятие');
      wrap.appendChild(hint);
    }

    return wrap;
  };

  CampSchedule.prototype._buildEventEl = function (ev) {
    var self = this;
    var startMin = timeToMinutes(ev.startTime) - START_HOUR * 60;
    var endMin = timeToMinutes(ev.endTime) - START_HOUR * 60;
    var top = minutesFromGridStartToY(startMin);
    var height = minutesRangeToHeight(startMin, endMin);

    var cat = CATEGORIES[ev.category] || CATEGORIES.education;
    var eventEl = el('div',
      'camp-schedule__event camp-schedule__event--cat-' + cat.cssClass +
      ' camp-schedule__event--' + this.mode);
    eventEl.style.top = top + 'px';
    eventEl.style.height = Math.max(height, 24) + 'px';
    eventEl.dataset.eventId = ev.id;

    var html = '<div class="camp-schedule__event-time">' +
      escapeHtml(ev.startTime) + ' – ' + escapeHtml(ev.endTime) + '</div>' +
      '<div class="camp-schedule__event-title">' + escapeHtml(ev.title || 'Без названия') + '</div>';

    if (ev.presenter) {
      html += '<div class="camp-schedule__event-presenter">' + escapeHtml(ev.presenter) + '</div>';
    }
    if (ev.note && height > 50) {
      html += '<div class="camp-schedule__event-note">' + escapeHtml(ev.note) + '</div>';
    }

    eventEl.innerHTML = html;

    if (this.mode === 'admin') {
      var handle = el('div', 'camp-schedule__resize-handle');
      eventEl.appendChild(handle);

      eventEl.addEventListener('click', function (e) {
        e.stopPropagation();
        self._openModal(ev);
      });

      handle.addEventListener('mousedown', function (e) {
        e.stopPropagation();
        e.preventDefault();
        self._startResize(ev, e);
      });
    } else {
      eventEl.addEventListener('click', function () {
        self._openViewModal(ev);
      });
    }

    return eventEl;
  };

  /* ─── Admin interactions ─── */

  CampSchedule.prototype._bindAdminEvents = function () {
    var self = this;
    var cols = this._root.querySelectorAll('.camp-schedule__day-col--admin');

    cols.forEach(function (col) {
      col.addEventListener('click', function (e) {
        if (e.target.closest('.camp-schedule__event')) return;
        var rect = col.getBoundingClientRect();
        var y = e.clientY - rect.top;
        var minutes = snapMinutes(yToMinutesFromGridStart(y) + START_HOUR * 60);
        minutes = clamp(minutes, START_HOUR * 60, END_HOUR * 60 - SNAP_MINUTES);
        var dayIndex = parseInt(col.dataset.dayIndex, 10);
        var startTime = minutesToTime(minutes);
        var endTime = minutesToTime(Math.min(minutes + 60, END_HOUR * 60));

        self._openModal({
          id: uid(),
          dayIndex: dayIndex,
          startTime: startTime,
          endTime: endTime,
          title: '',
          presenter: '',
          note: '',
          category: 'education'
        }, true);
      });
    });
  };

  CampSchedule.prototype._startResize = function (ev, e) {
    var self = this;
    var startY = e.clientY;
    var origEndMin = timeToMinutes(ev.endTime) - START_HOUR * 60;
    var origEndY = minutesFromGridStartToY(origEndMin);

    function onMove(me) {
      var dy = me.clientY - startY;
      var newEndMin = yToMinutesFromGridStart(origEndY + dy);
      var newEnd = clamp(
        snapMinutes(newEndMin) + START_HOUR * 60,
        timeToMinutes(ev.startTime) + SNAP_MINUTES,
        END_HOUR * 60
      );
      ev.endTime = minutesToTime(newEnd);
      self._render();
    }

    function onUp() {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      self._save();
    }

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  CampSchedule.prototype._editDayField = function (index, field, targetEl) {
    var self = this;
    var input = el('input', 'camp-schedule__day-edit-input');
    input.value = this.data.days[index][field] || '';
    if (field === 'date') {
      input.placeholder = '19 июля';
    }
    targetEl.replaceWith(input);
    input.focus();
    input.select();

    function commit() {
      self.data.days[index][field] = input.value.trim();
      self._save();
      self._render();
    }

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { input.blur(); }
      if (e.key === 'Escape') { self._render(); }
    });
  };

  /* ─── Modal ─── */

  CampSchedule.prototype._openModal = function (ev, isNew) {
    var self = this;
    this._closeModal();

    var overlay = el('div', 'camp-schedule__overlay');
    var modal = el('div', 'camp-schedule__modal');

    var header = el('div', 'camp-schedule__modal-header');
    header.appendChild(el('span', 'camp-schedule__modal-title',
      isNew ? 'Новое мероприятие' : 'Редактирование'));
    var closeBtn = el('button', 'camp-schedule__modal-close', '&times;');
    closeBtn.addEventListener('click', function () { self._closeModal(); });
    header.appendChild(closeBtn);
    modal.appendChild(header);

    var body = el('div', 'camp-schedule__modal-body');

    var dayIndex = typeof ev.dayIndex === 'number'
      ? ev.dayIndex
      : parseInt(ev.dayIndex, 10);
    if (isNaN(dayIndex)) dayIndex = 0;
    dayIndex = clamp(dayIndex, 0, this.data.days.length - 1);
    body.appendChild(this._dayField(dayIndex));

    var timeRow = el('div', 'camp-schedule__field-row');
    timeRow.appendChild(this._field('Время начала', 'startTime', 'time', ev.startTime));
    timeRow.appendChild(this._field('Время окончания', 'endTime', 'time', ev.endTime));
    body.appendChild(timeRow);

    body.appendChild(this._field('Название', 'title', 'text', ev.title));
    body.appendChild(this._field('Кто проводит', 'presenter', 'text', ev.presenter));
    body.appendChild(this._field('Примечание', 'note', 'textarea', ev.note));

    var catField = el('div', 'camp-schedule__field');
    catField.innerHTML = '<label>Категория</label>';
    var catSelect = el('select');
    catSelect.name = 'category';
    Object.keys(CATEGORIES).forEach(function (key) {
      var opt = el('option');
      opt.value = key;
      opt.textContent = CATEGORIES[key].label;
      if (key === ev.category) opt.selected = true;
      catSelect.appendChild(opt);
    });
    catField.appendChild(catSelect);
    body.appendChild(catField);

    modal.appendChild(body);

    var footer = el('div', 'camp-schedule__modal-footer' +
      (!isNew ? ' camp-schedule__modal-footer--split' : ''));

    if (!isNew) {
      var delBtn = el('button', 'camp-schedule__btn camp-schedule__btn--danger', 'Удалить');
      delBtn.addEventListener('click', function () {
        if (confirm('Удалить мероприятие «' + (ev.title || 'без названия') + '»?')) {
          self.data.events = self.data.events.filter(function (e) { return e.id !== ev.id; });
          self._save();
          self._closeModal();
          self._render();
        }
      });
      footer.appendChild(delBtn);
    } else {
      footer.appendChild(el('span'));
    }

    var actions = el('div');
    actions.style.display = 'flex';
    actions.style.gap = '8px';

    var cancelBtn = el('button', 'camp-schedule__btn', 'Отмена');
    cancelBtn.addEventListener('click', function () { self._closeModal(); });
    actions.appendChild(cancelBtn);

    var saveBtn = el('button', 'camp-schedule__btn camp-schedule__btn--primary', 'Сохранить');
    saveBtn.addEventListener('click', function () {
      var fields = body.querySelectorAll('[name]');
      var updated = Object.assign({}, ev);
      fields.forEach(function (f) {
        if (f.name === 'dayIndex') {
          updated.dayIndex = parseInt(f.value, 10);
        } else {
          updated[f.name] = f.value;
        }
      });

      if (isNaN(updated.dayIndex) || updated.dayIndex < 0 || updated.dayIndex >= self.data.days.length) {
        alert('Выберите день из списка');
        return;
      }

      if (timeToMinutes(updated.endTime) <= timeToMinutes(updated.startTime)) {
        alert('Время окончания должно быть позже времени начала');
        return;
      }

      if (isNew) {
        self.data.events.push(updated);
      } else {
        var idx = self.data.events.findIndex(function (e) { return e.id === ev.id; });
        if (idx !== -1) self.data.events[idx] = updated;
      }

      self._save();
      self._closeModal();
      self._render();
    });
    actions.appendChild(saveBtn);
    footer.appendChild(actions);

    modal.appendChild(footer);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    this._overlay = overlay;

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) self._closeModal();
    });

    var firstInput = body.querySelector('input');
    if (firstInput) firstInput.focus();
  };

  CampSchedule.prototype._openViewModal = function (ev) {
    var self = this;
    this._closeModal();

    var cat = CATEGORIES[ev.category] || CATEGORIES.education;
    var dayIdx = typeof ev.dayIndex === 'number' ? ev.dayIndex : parseInt(ev.dayIndex, 10) || 0;
    var day = this.data.days[dayIdx] || this.data.days[0];
    var dayLabel = day.date ? day.name + ', ' + day.date : day.name;
    var overlay = el('div', 'camp-schedule__overlay');
    var modal = el('div', 'camp-schedule__modal');

    var header = el('div', 'camp-schedule__modal-header');
    header.appendChild(el('span', 'camp-schedule__modal-title', escapeHtml(ev.title || 'Мероприятие')));
    var closeBtn = el('button', 'camp-schedule__modal-close', '&times;');
    closeBtn.addEventListener('click', function () { self._closeModal(); });
    header.appendChild(closeBtn);
    modal.appendChild(header);

    var body = el('div', 'camp-schedule__modal-body');
    body.innerHTML =
      '<div class="camp-schedule__field"><label>День</label><p>' + escapeHtml(dayLabel) + '</p></div>' +
      '<div class="camp-schedule__field"><label>Категория</label><p>' + escapeHtml(cat.label) + '</p></div>' +
      '<div class="camp-schedule__field"><label>Время</label><p>' +
        escapeHtml(ev.startTime) + ' – ' + escapeHtml(ev.endTime) + '</p></div>' +
      (ev.presenter
        ? '<div class="camp-schedule__field"><label>Кто проводит</label><p>' + escapeHtml(ev.presenter) + '</p></div>'
        : '') +
      (ev.note
        ? '<div class="camp-schedule__field"><label>Примечание</label><p>' + escapeHtml(ev.note) + '</p></div>'
        : '');

    modal.appendChild(body);

    var footer = el('div', 'camp-schedule__modal-footer');
    var closeBtn2 = el('button', 'camp-schedule__btn camp-schedule__btn--primary', 'Закрыть');
    closeBtn2.addEventListener('click', function () { self._closeModal(); });
    footer.appendChild(closeBtn2);
    modal.appendChild(footer);

    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    this._overlay = overlay;

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) self._closeModal();
    });
  };

  CampSchedule.prototype._dayField = function (selectedIndex) {
    var field = el('div', 'camp-schedule__field');
    field.innerHTML = '<label>День</label>';
    var select = el('select');
    select.name = 'dayIndex';
    this.data.days.forEach(function (day, i) {
      var opt = el('option');
      opt.value = String(i);
      opt.textContent = day.date ? day.name + ', ' + day.date : day.name;
      if (i === selectedIndex) opt.selected = true;
      select.appendChild(opt);
    });
    field.appendChild(select);
    return field;
  };

  CampSchedule.prototype._field = function (label, name, type, value) {
    var field = el('div', 'camp-schedule__field');
    field.innerHTML = '<label>' + escapeHtml(label) + '</label>';
    var input;
    if (type === 'textarea') {
      input = el('textarea');
    } else {
      input = el('input');
      input.type = type;
      if (type === 'time') {
        input.step = '900';
      }
    }
    input.name = name;
    input.value = value || '';
    field.appendChild(input);
    return field;
  };

  CampSchedule.prototype._closeModal = function () {
    if (this._overlay) {
      this._overlay.remove();
      this._overlay = null;
    }
  };

  /* ─── Import / Export ─── */

  CampSchedule.prototype._downloadJSON = function () {
    var blob = new Blob([this.exportJSON()], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'camp-schedule.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  var _exportLibsPromise = null;

  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[src="' + url + '"]')) {
        resolve();
        return;
      }
      var s = document.createElement('script');
      s.src = url;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Не удалось загрузить ' + url)); };
      document.head.appendChild(s);
    });
  }

  CampSchedule.prototype._loadExportLibs = function () {
    if (!_exportLibsPromise) {
      _exportLibsPromise = loadScript(
        'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
      ).then(function () {
        return loadScript(
          'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
        );
      });
    }
    return _exportLibsPromise;
  };

  CampSchedule.prototype._prepareExportElement = function () {
    var legend = this._root.querySelector('.camp-schedule__legend').cloneNode(true);
    var gridWrap = this._root.querySelector('.camp-schedule__grid-wrap').cloneNode(true);

    gridWrap.querySelectorAll('.camp-schedule__resize-handle').forEach(function (node) {
      node.remove();
    });
    gridWrap.querySelectorAll('.camp-schedule__empty-hint').forEach(function (node) {
      node.remove();
    });
    gridWrap.querySelectorAll('.camp-schedule__day-date--placeholder').forEach(function (node) {
      node.remove();
    });
    gridWrap.querySelectorAll('.camp-schedule__day-col--admin').forEach(function (node) {
      node.classList.remove('camp-schedule__day-col--admin');
    });
    gridWrap.querySelectorAll('.camp-schedule__event--admin').forEach(function (node) {
      node.classList.remove('camp-schedule__event--admin');
      node.classList.add('camp-schedule__event--view');
    });
    gridWrap.querySelectorAll('.camp-schedule__day-header--editable').forEach(function (node) {
      node.classList.remove('camp-schedule__day-header--editable');
    });

    var wrapper = el('div', 'camp-schedule camp-schedule--export');
    wrapper.appendChild(el('div', 'camp-schedule__export-title', 'Расписание мероприятий'));
    wrapper.appendChild(legend);
    wrapper.appendChild(gridWrap);

    wrapper.style.position = 'fixed';
    wrapper.style.left = '-10000px';
    wrapper.style.top = '0';
    wrapper.style.zIndex = '-1';
    document.body.appendChild(wrapper);

    var dayCount = this.data.days.length;
    wrapper.style.width = (52 + dayCount * 180) + 'px';

    return wrapper;
  };

  CampSchedule.prototype._cleanupExportElement = function (exportEl) {
    if (exportEl && exportEl.parentNode) {
      exportEl.parentNode.removeChild(exportEl);
    }
  };

  CampSchedule.prototype._captureExportCanvas = function () {
    var self = this;
    return this._loadExportLibs().then(function () {
      var exportEl = self._prepareExportElement();
      return html2canvas(exportEl, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#f8f9fb',
        width: exportEl.scrollWidth,
        height: exportEl.scrollHeight,
        windowWidth: exportEl.scrollWidth,
        windowHeight: exportEl.scrollHeight
      }).then(function (canvas) {
        self._cleanupExportElement(exportEl);
        return canvas;
      }).catch(function (err) {
        self._cleanupExportElement(exportEl);
        throw err;
      });
    });
  };

  CampSchedule.prototype._setExportButtonBusy = function (btn, busy, label) {
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy ? 'Сохранение…' : label;
  };

  CampSchedule.prototype._downloadPNG = function (btn) {
    var self = this;
    this._setExportButtonBusy(btn, true, 'Сохранить PNG');
    this._captureExportCanvas().then(function (canvas) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (!blob) {
            reject(new Error('Не удалось создать изображение'));
            return;
          }
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'camp-schedule.png';
          a.click();
          URL.revokeObjectURL(a.href);
          resolve();
        }, 'image/png');
      });
    }).catch(function (err) {
      alert('Ошибка сохранения PNG: ' + err.message);
    }).then(function () {
      self._setExportButtonBusy(btn, false, 'Сохранить PNG');
    });
  };

  CampSchedule.prototype._downloadPDF = function (btn) {
    var self = this;
    this._setExportButtonBusy(btn, true, 'Сохранить PDF');
    this._captureExportCanvas().then(function (canvas) {
      var imgData = canvas.toDataURL('image/png');
      var jsPDF = window.jspdf.jsPDF;
      var pdf = new jsPDF({
        orientation: canvas.width >= canvas.height ? 'landscape' : 'portrait',
        unit: 'px',
        format: [canvas.width, canvas.height],
        hotfixes: ['px_scaling']
      });
      pdf.addImage(imgData, 'PNG', 0, 0, canvas.width, canvas.height);
      pdf.save('camp-schedule.pdf');
    }).catch(function (err) {
      alert('Ошибка сохранения PDF: ' + err.message);
    }).then(function () {
      self._setExportButtonBusy(btn, false, 'Сохранить PDF');
    });
  };

  CampSchedule.prototype._triggerImport = function () {
    var self = this;
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', function () {
      var file = input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          self.importJSON(reader.result);
        } catch (e) {
          alert('Ошибка импорта: ' + e.message);
        }
      };
      reader.readAsText(file);
    });
    input.click();
  };

  /* ─── Static API ─── */

  CampSchedule.init = function (container, options) {
    return new CampSchedule(container, options);
  };

  CampSchedule.CATEGORIES = CATEGORIES;

  global.CampSchedule = CampSchedule;

})(typeof window !== 'undefined' ? window : this);
