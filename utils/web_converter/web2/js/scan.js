/* This software is licensed under the MIT License: https://github.com/spacehuhntech/esp8266_deauther */

var nameJson = [];
var scanJson = { aps: [], stations: [] };
var filterApIndex = -1;
var scheduledScanTimer = null;

function renderSignal(rssi) {
	var width = parseInt(rssi, 10) + 130;
	if (isNaN(width)) width = 0;
	if (width < 0) width = 0;
	if (width > 100) width = 100;

	var color;
	if (width < 50) color = "meter_red";
	else if (width < 70) color = "meter_orange";
	else color = "meter_green";

	return "<div class='meter_background'><div class='meter_forground " + color + "' style='width: " + width + "%;'><div class='meter_value'>" + esc(rssi) + "</div></div></div>";
}

function sanitizeScanJson() {
	if (!scanJson.aps) scanJson.aps = [];
	if (!scanJson.stations) scanJson.stations = [];
	var max = scanJson.aps.length;
	var clean = [];
	var i;
	for (i = 0; i < scanJson.stations.length; i++) {
		var ap = parseInt(scanJson.stations[i][5], 10);
		if (!isNaN(ap) && ap >= 0 && ap < max) clean.push(scanJson.stations[i]);
	}
	scanJson.stations = clean;
}

function countClientsForAp(apIdx) {
	var n = 0;
	var i;
	var ap;
	for (i = 0; i < scanJson.stations.length; i++) {
		ap = parseInt(scanJson.stations[i][5], 10);
		if (ap === apIdx) n++;
	}
	return n;
}

function getSelectedApIndices() {
	var sel = [];
	for (var i = 0; i < scanJson.aps.length; i++) {
		if (scanJson.aps[i][scanJson.aps[i].length - 1]) sel.push(i);
	}
	return sel;
}

function getFilterApIndex() {
	if (getE("filterByAp") && !getE("filterByAp").checked) return -1;
	if (filterApIndex >= 0) return filterApIndex;
	var selected = getSelectedApIndices();
	if (selected.length === 1) return selected[0];
	return -1;
}

function clearStationFilter() {
	filterApIndex = -1;
	if (getE("filterByAp")) getE("filterByAp").checked = false;
	drawScan();
}

function quoteCmd(s) {
	return (s || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function selectOnlyAp(apIdx, done) {
	getFile("run?cmd=deselect ap", function () {
		getFile("run?cmd=select ap " + apIdx, function () {
			var j;
			for (j = 0; j < scanJson.aps.length; j++) {
				scanJson.aps[j][scanJson.aps[j].length - 1] = (j === apIdx);
			}
			filterApIndex = apIdx;
			if (getE("filterByAp")) getE("filterByAp").checked = true;
			if (done) done();
		});
	});
}

function scanClientsForAp(apIdx) {
	if (scanJson.aps.length < 1) {
		showMessage("Сначала: Скан AP");
		return;
	}
	setScanStatus("Скан клиентов AP #" + apIdx + "…");
	selectOnlyAp(apIdx, function () {
		drawScan();
		scan(1);
	});
}

function findNameByMac(mac) {
	for (var i = 0; i < nameJson.length; i++) {
		if (nameJson[i][0] === mac) return i;
	}
	return -1;
}

function saveApToEeprom(apIdx) {
	if (scanJson.aps.length < 1 || apIdx < 0 || apIdx >= scanJson.aps.length) return;
	var ap = scanJson.aps[apIdx];
	var ch = ap[2];
	var label = quoteCmd(ap[1] || ap[0]);
	var mac = ap[5];
	var alreadySaved = findNameByMac(mac) >= 0;

	setScanStatus("Сохранение AP #" + apIdx + "…");

	function persistNames() {
		getFile("run?cmd=save names", function () {
			getFile("run?cmd=save settings", function () {
				getFile("names.json", function (res) {
					nameJson = JSON.parse(res);
					scanJson.aps[apIdx][1] = ap[0];
					drawScan();
					drawNames();
					showMessage("AP #" + apIdx + " сохранена");
					setScanStatus("Сохранено: канал " + ch + ", AP в «Сохранённые устройства»" + (alreadySaved ? " (обновлено)" : ""));
				});
			});
		});
	}

	selectOnlyAp(apIdx, function () {
		getFile("run?cmd=set channel " + ch, function () {
			if (alreadySaved) {
				persistNames();
				return;
			}
			if (nameJson.length >= 25) {
				showMessage("Device Name List is full!");
				return;
			}
			getFile('run?cmd=add name "' + label + '" -ap ' + apIdx + " -s", function () {
				scanJson.aps[apIdx][1] = ap[0];
				persistNames();
			});
		});
	});
}

function setScanStatus(msg) {
	if (getE("scanStatus")) getE("scanStatus").innerHTML = esc(msg);
}

function getOnlineStatus(timeStr) {
	var t = (timeStr || "").toLowerCase();
	if (t.indexOf("sec") >= 0) return { cls: "online-yes", label: "онлайн" };
	if (t.indexOf("min") >= 0) return { cls: "online-maybe", label: "недавно" };
	return { cls: "online-no", label: "давно" };
}

function getSecurityHints(enc) {
	enc = (enc || "").toUpperCase();
	var wps = "н/д";
	var pmf = "н/д";
	if (enc === "-" || enc === "") {
		wps = "—";
		pmf = "—";
	} else if (enc.indexOf("WPA2") >= 0) {
		wps = "н/д";
		pmf = "? (не в scan ESP)";
	} else if (enc.indexOf("WPA") >= 0) {
		pmf = "?";
	}
	return { wps: wps, pmf: pmf };
}

function exportScan() {
	var blob = new Blob([JSON.stringify(scanJson, null, 2)], { type: "application/json" });
	var a = document.createElement("a");
	a.href = URL.createObjectURL(blob);
	a.download = "scan-" + new Date().toISOString().slice(0, 19).replace(/:/g, "-") + ".json";
	a.click();
	URL.revokeObjectURL(a.href);
	showMessage("scan.json экспортирован");
}

function drawChannelMap() {
	var el = getE("channelMap");
	if (!el) return;
	var counts = [];
	var max = 0;
	var ch;
	var i;
	for (ch = 1; ch <= 14; ch++) counts[ch] = 0;
	for (i = 0; i < scanJson.aps.length; i++) {
		ch = parseInt(scanJson.aps[i][2], 10);
		if (ch >= 1 && ch <= 14) {
			counts[ch]++;
			if (counts[ch] > max) max = counts[ch];
		}
	}
	var html = "<div class='channel-map'>";
	for (ch = 1; ch <= 14; ch++) {
		var n = counts[ch] || 0;
		var h = max > 0 ? Math.round((n / max) * 40) : 0;
		html += "<div class='ch-cell" + (n > 0 ? " busy" : "") + "' title='Канал " + ch + ": " + n + " AP'>"
			+ "<div class='ch-num'>" + ch + "</div>"
			+ (n > 0 ? "<div class='ch-bar' style='height:" + h + "px'></div><div style='font-size:0.62rem;margin-top:2px'>" + n + "</div>" : "")
			+ "</div>";
	}
	html += "</div>";
	el.innerHTML = html;
}

function drawRssiChart() {
	var el = getE("rssiChart");
	if (!el) return;
	if (scanJson.aps.length === 0) {
		el.innerHTML = "<p style='opacity:0.8'>Нет AP — сначала скан</p>";
		return;
	}
	var items = [];
	var html = "";
	var i;
	var name;
	var rssi;
	var w;
	var ap;
	for (i = 0; i < scanJson.aps.length; i++) items.push({ idx: i, ap: scanJson.aps[i] });
	items.sort(function (a, b) { return parseInt(b.ap[3], 10) - parseInt(a.ap[3], 10); });
	for (i = 0; i < items.length && i < 20; i++) {
		ap = items[i].ap;
		rssi = parseInt(ap[3], 10);
		if (isNaN(rssi)) rssi = -90;
		w = Math.min(100, Math.max(5, rssi + 130));
		name = ap[1] || ap[0];
		if (name.length > 18) name = name.substring(0, 18) + "…";
		html += "<div class='rssi-row' title='" + esc(ap[0]) + " ch" + ap[2] + "'>"
			+ "<div class='rssi-label'>#" + items[i].idx + " " + esc(name) + " (" + rssi + ")</div>"
			+ "<div class='rssi-bar-bg'><div class='rssi-bar-fg' style='width:" + w + "%'></div></div>"
			+ "</div>";
	}
	el.innerHTML = html;
}

function toggleScheduledScan() {
	if (scheduledScanTimer) {
		clearInterval(scheduledScanTimer);
		scheduledScanTimer = null;
		getE("schedScanBtn").innerHTML = "Вкл";
		setScanStatus("Автоскан выключен");
		return;
	}
	if (getSelectedApIndices().length !== 1) {
		showMessage("Выберите одну AP для автоскана");
		return;
	}
	var min = parseInt(getE("schedScanMin").value, 10) || 5;
	if (min < 1) min = 1;
	getE("schedScanBtn").innerHTML = "Выкл";
	setScanStatus("Автоскан каждые " + min + " мин");
	scheduledScanTimer = setInterval(function () {
		if (getSelectedApIndices().length === 1) scan(1);
	}, min * 60 * 1000);
}

function cloneApSsid(apId) {
	getFile("run?cmd=add ssid -ap " + apId + " -cl 1", function () {
		showMessage("SSID добавлен в список (страница SSIDs)");
	});
}

function captureHandshakeForStation(stIdx) {
	var apIdx = parseInt(scanJson.stations[stIdx][5], 10);
	if (isNaN(apIdx) || apIdx < 0) {
		var sel = getSelectedApIndices();
		if (sel.length === 1) apIdx = sel[0];
		else {
			showMessage("Выберите AP или клиента с известной AP");
			return;
		}
	}
	captureHandshake(apIdx, stIdx);
}

function captureHandshake(apIdx, stIdx) {
	if (scanJson.aps.length < 1) {
		showMessage("Сначала: Скан AP");
		return;
	}
	if (!window.confirm("Захват handshake ~40 с.\nWi‑Fi к ESP отключится.\nТолько СВОЯ тестовая сеть! Продолжить?")) return;
	var sec = 40;
	var cmd = "capture handshake -ap " + apIdx + " -t " + sec + "s";
	if (stIdx >= 0) cmd += " -st " + stIdx;

	var hint = stIdx >= 0
		? "HS клиент #" + stIdx + " / AP #" + apIdx
		: "HS AP #" + apIdx;
	setScanStatus(hint + " ~" + sec + " с — Wi‑Fi к ESP пропадёт, затем снова «Войти: cicada3301»");
	selectOnlyAp(apIdx, function () {
		getFile("run?cmd=stop attack", function () {
			getFile("run?cmd=stop scan", function () {
				getFile("run?cmd=" + cmd, function () {
					pollHandshakeStatus(0, sec);
				});
			});
		});
	});
}

function formatHsStatus(hs) {
	return "HS: M1=" + (hs.m1 ? "✓" : "·") + " M2=" + (hs.m2 ? "✓" : "·") + " M3=" + (hs.m3 ? "✓" : "·") + " M4=" + (hs.m4 ? "✓" : "·");
}

function pollHandshakeStatus(attempt, maxSec) {
	if (attempt > maxSec / 2 + 12) {
		setScanStatus("Переподключитесь к ESP → «Обновить» или снова HS. Файл: handshake.cap");
		return;
	}
	setTimeout(function () {
		getFile("handshake.json", function (res) {
			var hs;
			try {
				hs = JSON.parse(res);
			} catch (e) {
				if (attempt < 4) {
					setScanStatus("Захват… переподключитесь к ESP через ~" + maxSec + " с (" + (attempt + 1) + ")");
				}
				pollHandshakeStatus(attempt + 1, maxSec);
				return;
			}
			if (hs.active) {
				setScanStatus(formatHsStatus(hs) + " — идёт захват…");
				pollHandshakeStatus(attempt + 1, maxSec);
				return;
			}
			if (hs.complete) {
				setScanStatus("Handshake OK — <a href='handshake.cap' download>скачать handshake.cap</a> (hashcat/aircrack)");
				showMessage("Handshake captured");
				return;
			}
			if (hs.m2) {
				setScanStatus(formatHsStatus(hs) + " — частично. <a href='handshake.cap' download>скачать .cap</a> или повторить HS");
			} else {
				setScanStatus("Handshake не пойман (mask " + hs.mask + "). Клиент должен быть онлайн; PMF/WPA3 мешают — повторите HS");
			}
		}, 8000, "GET", function () {
			if (attempt >= 3 && attempt < maxSec / 2) {
				setScanStatus("Захват… Wi‑Fi к ESP отключён ~" + maxSec + " с — подключитесь снова");
			}
			pollHandshakeStatus(attempt + 1, maxSec);
		});
	}, 2000);
}

function checkHandshakeStatus() {
	getFile("handshake.json", function (res) {
		try {
			var hs = JSON.parse(res);
			if (hs.complete) {
				setScanStatus("Последний HS OK — <a href='handshake.cap' download>handshake.cap</a> · " + formatHsStatus(hs));
			} else if (hs.active) {
				setScanStatus(formatHsStatus(hs) + " — захват ещё идёт");
			} else if (hs.mask > 0) {
				setScanStatus("Последний HS частичный (mask " + hs.mask + ") — <a href='handshake.cap' download>.cap</a>");
			} else {
				setScanStatus("Handshake ещё не захватывали — кнопка HS на AP или клиенте");
			}
		} catch (e) {
			setScanStatus("Нет handshake.json — сначала нажмите HS");
		}
	}, 5000, "GET", function () {
		setScanStatus("Нет handshake.json на ESP");
	});
}

function deauthStation(stId) {
	if (!window.confirm("Deauth этого клиента ~30 с. Только своя лабораторная AP!")) return;
	getFile("run?cmd=stop attack", function () {
		getFile("run?cmd=deselect stations", function () {
			getFile("run?cmd=select station " + stId, function () {
				getFile("run?cmd=attack -d -t 30s", function () {
					showMessage("Deauth 30s для станции #" + stId);
					setScanStatus("Deauth запущен — соединение с ESP может оборваться");
				});
			});
		});
	});
}

function updateWorkflow() {
	var steps = ["wf1", "wf2", "wf3", "wf4", "wf5", "wf6"];
	var i;
	for (i = 0; i < steps.length; i++) {
		if (!getE(steps[i])) continue;
		getE(steps[i]).className = "step";
	}
	var apCount = scanJson.aps.length;
	var sel = getSelectedApIndices();
	var stCount = scanJson.stations.length;
	var selSt = 0;
	for (i = 0; i < scanJson.stations.length; i++) {
		if (scanJson.stations[i][scanJson.stations[i].length - 1]) selSt++;
	}

	if (getE("wf1")) getE("wf1").className = apCount > 0 ? "step done" : "step active";
	if (getE("wf2")) getE("wf2").className = sel.length > 0 ? "step done" : (apCount > 0 ? "step active" : "step");
	if (getE("wf3")) getE("wf3").className = stCount > 0 ? "step done" : (sel.length > 0 ? "step active" : "step");
	if (getE("wf4")) getE("wf4").className = stCount > 0 ? "step done" : "step";
	if (getE("wf5")) getE("wf5").className = (stCount > 0 && getFilterApIndex() >= 0) ? "step done" : "step";
	if (getE("wf6")) getE("wf6").className = selSt > 0 ? "step active" : "step";
}

function drawScan() {
	var html;
	var selected;
	var apName;
	var lock;
	var selectLabel;
	var apIdx;
	var clientCount;
	var filterAp = getFilterApIndex();
	var visibleStations = 0;

	// Access Points
	getE("apNum").innerHTML = scanJson.aps.length;
	html = "";

	for (var i = 0; i < scanJson.aps.length; i++) {
		selected = scanJson.aps[i][scanJson.aps[i].length - 1];
		selectLabel = selected
			? "<span class='desktop-only'>Снять</span><span class='mobile-only'>Снять</span>"
			: "<span class='desktop-only'>Выбрать</span><span class='mobile-only'>Выбрать</span>";
		apName = scanJson.aps[i][1].length > 0
			? esc(scanJson.aps[i][1])
			: esc(scanJson.aps[i][0]);
		lock = scanJson.aps[i][4] == "-" ? "" : "&#x1f512;";
		clientCount = countClientsForAp(i);
		var sec = getSecurityHints(scanJson.aps[i][4]);

		html += "<div class='card" + (selected ? " selected" : "") + "'>"
			+ "<div class='card-header'>"
			+ "<span class='scan-title scan-ellipsis' title='" + esc(scanJson.aps[i][0]) + "'>#" + i + " " + esc(scanJson.aps[i][0]) + "</span>"
			+ "<span class='scan-lock'>" + lock + "</span>"
			+ "</div>"
			+ "<div class='select-btns' style='margin-bottom:0.5rem'>"
			+ "<button class='green compact-button' style='width:100%' onclick='saveApToEeprom(" + i + ")'>"
			+ "<span class='desktop-only'>Сохранить в EEPROM</span><span class='mobile-only'>В EEPROM</span>"
			+ "</button></div>"
			+ "<div class='card-body'>"
			+ "<p><strong>Название:</strong> <span class='scan-ellipsis' title='" + (scanJson.aps[i][1].length > 0 ? esc(scanJson.aps[i][1]) : "") + "'>" + apName + "</span></p>"
			+ "<p><strong>Канал:</strong> " + esc(scanJson.aps[i][2]) + "</p>"
			+ "<p><strong>Сигнал:</strong> " + renderSignal(scanJson.aps[i][3]) + "</p>"
			+ "<p><strong>Шифрование:</strong> <span class='scan-ellipsis' title='" + esc(scanJson.aps[i][4]) + "'>" + esc(scanJson.aps[i][4]) + "</span></p>"
			+ "<p><strong>MAC:</strong> <span class='scan-mono scan-ellipsis' title='" + esc(scanJson.aps[i][5]) + "'>" + esc(scanJson.aps[i][5]) + "</span></p>"
			+ "<p><strong>Производитель:</strong> <span class='scan-ellipsis' title='" + esc(scanJson.aps[i][6]) + "'>" + esc(scanJson.aps[i][6]) + "</span></p>"
			+ "<p><strong>Клиентов:</strong> " + clientCount + "</p>"
			+ "<p class='sec-hint'><strong>WPS:</strong> " + sec.wps + " · <strong>PMF:</strong> " + sec.pmf + "</p>"
			+ "</div>"
			+ "<div class='select-btns'>"
			+ "<button class='compact-button' onclick='selectRow(0," + i + "," + (selected ? "false" : "true") + ")'>" + selectLabel + "</button>"
			+ "<button class='compact-button' onclick='scanClientsForAp(" + i + ")'><span class='desktop-only'>Клиенты</span><span class='mobile-only'>Клиент.</span></button>"
			+ "<button class='compact-button orange' title='Клонировать имя сети в список SSID (Beacon/Probe)' onclick='cloneApSsid(" + i + ")'><span class='desktop-only'>Клон SSID</span><span class='mobile-only'>SSID</span></button>"
			+ "<button class='compact-button purple' title='Эксперимент: deauth + захват EAPOL (только своя AP!)' onclick='captureHandshake(" + i + ",-1)'><span class='desktop-only'>HS</span><span class='mobile-only'>HS</span></button>"
			+ "<button class='red' onclick='remove(0," + i + ")'>X</button>"
			+ "</div>"
			+ "</div>";
	}

	if (scanJson.aps.length === 0) {
		html = "<div class='card'><div class='card-body'>Нет точек доступа — нажмите «Скан AP»</div></div>";
	}

	getE("apTable").innerHTML = html;

	// Stations
	html = "";

	for (var i = 0; i < scanJson.stations.length; i++) {
		apIdx = parseInt(scanJson.stations[i][5], 10);
		if (isNaN(apIdx) || apIdx < 0 || apIdx >= scanJson.aps.length) continue;
		if (filterAp >= 0 && apIdx !== filterAp) continue;

		visibleStations++;
		selected = scanJson.stations[i][scanJson.stations[i].length - 1];
		selectLabel = selected
			? "<span class='desktop-only'>Снять</span><span class='mobile-only'>Выкл</span>"
			: "<span class='desktop-only'>Выбрать</span><span class='mobile-only'>Вкл</span>";
		var ap = "";
		if (apIdx >= 0 && scanJson.aps[apIdx])
			ap = esc(scanJson.aps[apIdx][0]);

		var online = getOnlineStatus(scanJson.stations[i][6]);

		html += "<div class='card" + (selected ? " selected" : "") + "'>"
			+ "<div class='card-header'>"
			+ "<span class='scan-title scan-ellipsis' title='" + esc(scanJson.stations[i][0]) + "'>#" + i + " <span class='scan-mono'>" + esc(scanJson.stations[i][0]) + "</span></span>"
			+ "<span class='scan-side'>Ch " + esc(scanJson.stations[i][1]) + "</span>"
			+ "</div>"
			+ "<div class='card-body'>"
			+ "<p><strong>Производитель:</strong> <span class='scan-ellipsis' title='" + esc(scanJson.stations[i][3]) + "'>" + esc(scanJson.stations[i][3]) + "</span></p>"
			+ "<p><strong>Название:</strong> <span class='scan-ellipsis' title='" + (scanJson.stations[i][2].length > 0 ? esc(scanJson.stations[i][2]) : "") + "'>" + (scanJson.stations[i][2].length > 0 ? esc(scanJson.stations[i][2]) : "<button onclick='add(1," + i + ")'>" + lang("add") + "</button>") + "</span></p>"
			+ "<p><strong>Пакеты:</strong> " + esc(scanJson.stations[i][4]) + "</p>"
			+ "<p><strong>АП:</strong> <span class='scan-ellipsis' title='" + ap + "'>" + ap + "</span></p>"
			+ "<p><strong>Активность:</strong> <span class='badge-online " + online.cls + "'>" + online.label + "</span> · " + esc(scanJson.stations[i][6]) + "</p>"
			+ "</div>"
			+ "<div class='select-btns'>"
			+ "<button class='compact-button' onclick='selectRow(1," + i + "," + (selected ? "false" : "true") + ")'>" + selectLabel + "</button>"
			+ "<button class='compact-button purple' onclick='captureHandshakeForStation(" + i + ")' title='Захват handshake с этим клиентом'><span class='desktop-only'>HS</span><span class='mobile-only'>HS</span></button>"
			+ "<button class='red compact-button' onclick='deauthStation(" + i + ")'><span class='desktop-only'>Deauth</span><span class='mobile-only'>Deauth</span></button>"
			+ "<button class='red' onclick='remove(1," + i + ")'>X</button>"
			+ "</div>"
			+ "</div>";
	}

	getE("stNum").innerHTML = visibleStations;

	if (getE("stFilterHint")) {
		if (filterAp >= 0 && scanJson.aps[filterAp]) {
			getE("stFilterHint").innerHTML = "(фильтр: " + esc(scanJson.aps[filterAp][0]) + ", всего " + scanJson.stations.length + ")";
		} else {
			getE("stFilterHint").innerHTML = scanJson.stations.length > 0 ? "(все " + scanJson.stations.length + ")" : "";
		}
	}

	if (visibleStations === 0) {
		if (scanJson.stations.length === 0) {
			html = "<div class='card'><div class='card-body'>Нет станций — выберите AP и нажмите «Скан клиентов»</div></div>";
		} else if (filterAp >= 0) {
			html = "<div class='card'><div class='card-body'>Нет клиентов у выбранной AP. Увеличьте время скана или нажмите «Показать всех».</div></div>";
		}
	}

	getE("stTable").innerHTML = html;
	drawChannelMap();
	drawRssiChart();
	updateWorkflow();
}

function drawNames() {
	var html;
	var selected;

	getE("nNum").innerHTML = nameJson.length;
	html = "";

	for (var i = 0; i < nameJson.length; i++) {
		selected = nameJson[i][nameJson[i].length - 1];
		selectLabel = selected
			? "<span class='desktop-only'>Снять</span><span class='mobile-only'>Выкл</span>"
			: "<span class='desktop-only'>Выбрать</span><span class='mobile-only'>Вкл</span>";

		html += "<div class='card" + (selected ? " selected" : "") + "'>"
			+ "<div class='card-header'><span class='scan-title scan-ellipsis' title='" + esc(nameJson[i][2]) + "'>#" + i + " " + esc(nameJson[i][2].substring(0, 16)) + "</span><span class='scan-side scan-ellipsis' title='" + esc(nameJson[i][1]) + "'>" + esc(nameJson[i][1]) + "</span></div>"
			+ "<div class='card-body'>"
			+ "<p><strong>MAC:</strong> <input class='scan-mono-input' type='text' id='name_" + i + "_mac' value='" + esc(nameJson[i][0]) + "'></p>"
			+ "<p><strong>Название:</strong> <input type='text' id='name_" + i + "_name' value='" + esc(nameJson[i][2].substring(0, 16)) + "'></p>"
			+ "<p><strong>AP-BSSID:</strong> <input class='scan-mono-input' type='text' id='name_" + i + "_apbssid' value='" + esc(nameJson[i][3]) + "'></p>"
			+ "<p><strong>Канал:</strong> <input type='number' id='name_" + i + "_ch' value='" + esc(nameJson[i][4]) + "'></p>"
			+ "</div>"
			+ "<div class='select-btns'>"
			+ "<button class='green compact-button' onclick='save(" + i + ")'><span class='desktop-only'>" + lang("save") + "</span><span class='mobile-only'>ОК</span></button>"
			+ "<button class='compact-button' onclick='selectRow(2," + i + "," + (selected ? "false" : "true") + ")'>" + selectLabel + "</button>"
			+ "<button class='red' onclick='remove(2," + i + ")'>X</button>"
			+ "</div>"
			+ "</div>";
	}

	if (nameJson.length === 0) {
		html = "<div class='card'><div class='card-body'>Нет сохранённых устройств</div></div>";
	}

	getE("nTable").innerHTML = html;
}

var duts;
var elxtime;

function buildScanCmd(type) {
	var chSel = getE("ch").options[getE("ch").selectedIndex].value;

	if (type === 1) {
		var sel = getSelectedApIndices();
		var scanSec = parseInt(getE("scanTime").value, 10) || 30;
		if (scanSec < 15) scanSec = 15;
		if (scanSec > 45) scanSec = 45;
		getE("scanTime").value = scanSec;
		if (sel.length === 1) chSel = String(scanJson.aps[sel[0]][2]);
		return "scan stations -t " + scanSec + "s -ch " + chSel;
	}

	if (type === 0 && chSel !== "all") {
		return "scan aps -ch " + chSel;
	}
	return "scan aps ";
}

function runScanCmd(type, elxtime) {
	getE('RButton').disabled = true;
	duts = type;
	setTimeout(buttonFunc, elxtime);
	if (type === 1) {
		pollScanResults(elxtime + 500, 0);
	} else {
		setTimeout(load, elxtime + 500);
	}
}

function setChannelDropdown(ch) {
	var chEl = getE("ch");
	if (!chEl) return;
	var i;
	for (i = 0; i < chEl.options.length; i++) {
		if (chEl.options[i].value === String(ch)) {
			chEl.selectedIndex = i;
			return;
		}
	}
}

function pollScanResults(delayMs, attempt) {
	setTimeout(function () {
		getFile("run?cmd=save scan", function () {
			getFile("scan.json", function (res) {
				var data = JSON.parse(res);
				var st = data.stations ? data.stations.length : 0;
				var pkts = data.sniff_pkts || 0;
				scanJson = data;
				sanitizeScanJson();
				drawScan();

				if (st === 0 && attempt < 8) {
					setScanStatus("Скан… пакетов " + pkts + ", клиентов " + st + " — переподключитесь к ESP и подождите (" + (attempt + 2) + "/9)");
					pollScanResults(4000, attempt + 1);
					return;
				}

				showMessage("connected");
				if (st > 0) {
					setScanStatus("Клиентов: " + st + ", пакетов в эфире: " + pkts);
				} else if (pkts < 5) {
					setScanStatus("Нет пакетов (" + pkts + ") — прошивка с sniff_pkts? Канал AP, 30–45 с, телефон/ПК на Wi‑Fi цели");
				} else {
					setScanStatus("Пакеты есть (" + pkts + "), клиентов 0 — PMF/WPA3 или другая AP на канале");
				}
				getE('RButton').disabled = false;
			}, 15000);
		});
	}, delayMs);
}

function startStationScanOnDevice(done) {
	var sel = getSelectedApIndices();
	if (sel.length !== 1) {
		getFile("run?cmd=" + buildScanCmd(1), done);
		return;
	}

	var apIdx = sel[0];
	var ch = scanJson.aps[apIdx][2];
	setChannelDropdown(ch);

	getFile("run?cmd=deselect ap", function () {
		getFile("run?cmd=select ap " + apIdx, function () {
			getFile("run?cmd=set channel " + ch, function () {
				getFile("run?cmd=" + buildScanCmd(1), done);
			});
		});
	});
}

function scan(type) {
	if (type === 1) {
		if (scanJson.aps.length < 1) {
			showMessage("Сначала: Скан AP");
			setScanStatus("Нужен список AP (шаг 1)");
			return;
		}
		var selected = getSelectedApIndices();
		if (selected.length < 1) {
			showMessage("Выберите одну AP");
			setScanStatus("Выберите целевую AP (шаг 2)");
			return;
		}
		if (selected.length > 1) {
			showMessage("Выберите только одну AP");
			setScanStatus("Снимите лишние AP — нужна одна цель");
			return;
		}
		filterApIndex = selected[0];
		if (getE("filterByAp")) getE("filterByAp").checked = true;
	}

	getE('RButton').disabled = true;

	switch (type) {
		case 0:
			getE('scanOne').disabled = true;
			getE('scanZero').style.visibility = 'hidden';
			elxtime = 8000;
			setScanStatus("Скан AP… ~8 с");
			getFile("run?cmd=" + buildScanCmd(0));
			runScanCmd(0, elxtime);
			return;
		case 1:
			getE('scanZero').disabled = true;
			getE('scanOne').style.visibility = 'hidden';
			var sec = parseInt(getE("scanTime").value, 10) || 30;
			if (sec < 15) sec = 15;
			if (sec > 45) sec = 45;
			getE("scanTime").value = sec;
			elxtime = sec * 1000 + 12000;
			setScanStatus("Wi‑Fi к ESP отключится ~" + sec + " с (канал " + scanJson.aps[getSelectedApIndices()[0]][2] + ") — затем снова «Войти: cicada3301»");
			startStationScanOnDevice(function () {
				runScanCmd(1, elxtime);
			});
			return;
	}

	getFile("run?cmd=" + buildScanCmd(type));
	runScanCmd(type, elxtime);
}

function buttonFunc() {
	switch (duts) {
		case 0:
			getE('scanZero').style.visibility = 'visible';
			getE('scanOne').disabled = false;
			setScanStatus("Скан AP завершён — нажмите «Обновить», затем выберите AP");
			break;
		case 1:
			getE('scanOne').style.visibility = 'visible';
			getE('scanZero').disabled = false;
			setScanStatus("Скан завершён — переподключитесь к ESP и нажмите «Обновить»");
			break;
	}
	getE('RButton').disabled = false;
}

function load() {
	getFile("run?cmd=save scan", function () {
		getFile("scan.json", function (res) {
			scanJson = JSON.parse(res);
			sanitizeScanJson();
			showMessage("connected");
			drawScan();
			if (scanJson.aps.length === 0 && scanJson.stations.length === 0) {
				setScanStatus("Нажмите «Скан AP», затем выберите одну сеть и «Скан клиентов»");
			} else {
				setScanStatus("");
			}
		}, 15000);
	});
	getFile("run?cmd=save names", function () {
		getFile("names.json", function (res) {
			nameJson = JSON.parse(res);
			drawNames();
		});
	});
}

function selectRow(type, id, selected) {
	var j;
	switch (type) {
		case 0:
			if (selected) {
				for (j = 0; j < scanJson.aps.length; j++) {
					if (j !== id && scanJson.aps[j][scanJson.aps[j].length - 1]) {
						scanJson.aps[j][scanJson.aps[j].length - 1] = false;
						getFile("run?cmd=deselect ap " + j);
					}
				}
				filterApIndex = id;
				if (getE("filterByAp")) getE("filterByAp").checked = true;
			} else if (filterApIndex === id) {
				filterApIndex = -1;
			}
			scanJson.aps[id][scanJson.aps[id].length - 1] = selected;
			drawScan();
			getFile("run?cmd=" + (selected ? "" : "de") + "select ap " + id);
			if (selected) {
				setChannelDropdown(scanJson.aps[id][2]);
				setScanStatus("AP #" + id + " — канал " + scanJson.aps[id][2] + ", «Скан ST» 30–45 с");
			}
			break;
		case 1:
			if (selected) {
				for (j = 0; j < scanJson.stations.length; j++) {
					if (j !== id && scanJson.stations[j][scanJson.stations[j].length - 1]) {
						scanJson.stations[j][scanJson.stations[j].length - 1] = false;
						getFile("run?cmd=deselect station " + j);
					}
				}
			}
			scanJson.stations[id][scanJson.stations[id].length - 1] = selected;
			drawScan();
			getFile("run?cmd=" + (selected ? "" : "de") + "select station " + id);
			if (selected) {
				setScanStatus("Клиент выбран — откройте «Атаки» → Deauth (только своя AP!)");
			}
			break;
		case 2:
			save(id);
			nameJson[id][5] = selected;
			drawNames();
			getFile("run?cmd=" + (selected ? "" : "de") + "select name " + id);
	}
}

function remove(type, id) {
	switch (type) {
		case 0:
			scanJson.aps.splice(id, 1);
			if (filterApIndex === id) filterApIndex = -1;
			else if (filterApIndex > id) filterApIndex--;
			drawScan();
			getFile("run?cmd=remove ap " + id);
			break;
		case 1:
			scanJson.stations.splice(id, 1);
			drawScan();
			getFile("run?cmd=remove station " + id);
			break;
		case 2:
			nameJson.splice(id, 1);
			drawNames();
			getFile("run?cmd=remove name " + id);
	}
}

function save(id) {
	var mac = (getE("name_" + id + "_mac").value || getE("name_" + id + "_mac").innerHTML || "").replace("<br>", "");
	var name = (getE("name_" + id + "_name").value || getE("name_" + id + "_name").innerHTML || "").replace("<br>", "");
	var apbssid = (getE("name_" + id + "_apbssid").value || getE("name_" + id + "_apbssid").innerHTML || "").replace("<br>", "");
	var ch = (getE("name_" + id + "_ch").value || getE("name_" + id + "_ch").innerHTML || "").replace("<br>", "");
	var changed = mac != nameJson[id][0] || name != nameJson[id][2] || apbssid != nameJson[id][3] || ch != nameJson[id][4];
	if (changed) {
		nameJson[id][0] = mac;
		nameJson[id][2] = name;
		nameJson[id][3] = apbssid;
		nameJson[id][4] = ch;

		if (nameJson[id][0].length != 17) {
			showMessage("ERROR: MAC invalid");
			return;
		}

		getFile("run?cmd=replace name " + id + " -n \"" + nameJson[id][2] + "\" -m \"" + nameJson[id][0] + "\" -ch " + nameJson[id][4] + " -b \"" + nameJson[id][3] + "\" " + (nameJson[id][5] ? "-s" : ""));

		drawNames();
	}
}

function add(type, id) {
	if (nameJson.length >= 25) {
		showMessage("Device Name List is full!");
		return;
	}

	switch (type) {
		case 0:
			getFile("run?cmd=add name \"" + scanJson.aps[id][0] + "\" -ap " + id);
			scanJson.aps[id][1] = scanJson.aps[id][0];
			nameJson.push([scanJson.aps[id][5], scanJson.aps[id][6], scanJson.aps[id][0], "", scanJson.aps[id][2], false]);
			drawScan();
			break;
		case 1:
			getFile("run?cmd=add name \"" + scanJson.stations[id][0] + "\" station " + id);
			scanJson.stations[id][2] = "device_" + nameJson.length;
			var apMac = "";
			if (scanJson.stations[id][5] >= 0 && scanJson.aps[scanJson.stations[id][5]]) {
				apMac = scanJson.aps[scanJson.stations[id][5]][5];
			}
			nameJson.push([scanJson.stations[id][0], scanJson.stations[id][3], "device_" + nameJson.length, apMac, scanJson.stations[id][1], false]);
			drawScan();
			break;
		case 2:
			getFile("run?cmd=add name device_" + nameJson.length + " -m 00:00:00:00:00:00 -ch 1");
			nameJson.push(["00:00:00:00:00:00", "", "device_" + nameJson.length, "", 1, false]);
			drawNames();
	}

	drawNames();
}

function selectAll(type, select) {
	switch (type) {
		case 0:
			getFile("run?cmd=" + (select ? "" : "de") + "select aps");
			for (var i = 0; i < scanJson.aps.length; i++) scanJson.aps[i][7] = select;
			drawScan();
			break;
		case 1:
			getFile("run?cmd=" + (select ? "" : "de") + "select stations");
			for (var i = 0; i < scanJson.stations.length; i++) scanJson.stations[i][7] = select;
			drawScan();
			break;
		case 2:
			getFile("run?cmd=" + (select ? "" : "de") + "select names");
			for (var i = 0; i < nameJson.length; i++) nameJson[i][5] = select;
			drawNames();
	}
}

if (getE("filterByAp")) {
	getE("filterByAp").addEventListener("change", function () {
		if (this.checked && filterApIndex < 0) {
			var sel = getSelectedApIndices();
			if (sel.length === 1) filterApIndex = sel[0];
		}
		drawScan();
	});
}
