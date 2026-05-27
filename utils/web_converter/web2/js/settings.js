/* This software is licensed under the MIT License: https://github.com/spacehuhntech/esp8266_deauther */

var settingsJson = {};

function load() {
	getFile("settings.json", function (res) {
		settingsJson = JSON.parse(res);
		getFile("auth/password", function (pwd) {
			settingsJson.authPassword = pwd;
			showMessage("connected");
			draw();
		});
	});
}

function draw() {
	var html = "";
	for (var key in settingsJson) {
		if (settingsJson.hasOwnProperty(key)) {
			// Пропускаем display, displayTimeout и version
			if (key === "display" || key === "displayTimeout" || key === "version") {
				continue;
			}
			var safeKey = esc(key);
			html += "<div class='setting-card'>"
				+ "<div class='setting-title'>" + safeKey + "</div>"
				+ "<p class='setting-desc'>" + lang("setting_" + key) + "</p>";

			if (typeof settingsJson[key] == "boolean") {
				html += "<label class='checkbox-label'><input type='checkbox' name='" + safeKey + "' " + (settingsJson[key] ? "checked" : "") + " onchange='save(\"" + key + "\",this.checked)'><span>" + (settingsJson[key] ? "Enabled" : "Disabled") + "</span></label>";
			} else if (typeof settingsJson[key] == "number") {
				html += "<input type='number' name='" + safeKey + "' value='" + esc(settingsJson[key]) + "' onchange='save(\"" + key + "\",parseInt(this.value,10))'>";
			} else if (typeof settingsJson[key] == "string") {
				html += "<input type='text' name='" + safeKey + "' value='" + esc(settingsJson[key].toString()) + "' " + (key == "version" ? "readonly" : "") + " onchange='save(\"" + key + "\",this.value)'>";
			}

			html += "</div>";
		}
	}
	getE("settingsList").innerHTML = html;
}

function save(key, value) {
	if (key) {
		settingsJson[key] = value;

		if (key == "authPassword") {
			getFile("auth/password?value=" + encodeURIComponent(value));
			return;
		}

		getFile("run?cmd=set " + key + " \"" + value + "\"");
	} else {
		getFile("run?cmd=save settings", function (res) {
			load();
		});
	}
}
