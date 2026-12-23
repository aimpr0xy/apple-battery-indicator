// SPDX-License-Identifier: GPL-2.0-only
// Top bar battery indicators for connected Apple HID devices.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const POWER_SUPPLY_DIR = '/sys/class/power_supply';
const APPLE_VENDOR_ID = '004C';
const POLL_INTERVAL_SECONDS = 10;
const LOW_BATTERY_THRESHOLD = 15;

// Matches e.g. .../0005:004C:0269.0003/power_supply/...
const HID_PATH_RE = /\/([0-9A-Fa-f]{4}):([0-9A-Fa-f]{4}):([0-9A-Fa-f]{4})\.[0-9A-Fa-f]+\/power_supply\//;

const BUS_NAMES = {
    '0003': 'USB',
    '0005': 'Bluetooth',
};

const decoder = new TextDecoder();

function readSysfsText(dirPath, attr) {
    try {
        const file = Gio.File.new_for_path(GLib.build_filenamev([dirPath, attr]));
        const [ok, contents] = file.load_contents(null);
        if (!ok)
            return null;
        return decoder.decode(contents).trim();
    } catch {
        return null;
    }
}

function getDeviceIconName(modelName) {
    const lower = modelName.toLowerCase();
    if (lower.includes('keyboard'))
        return 'input-keyboard-symbolic';
    if (lower.includes('mouse'))
        return 'input-mouse-symbolic';
    if (lower.includes('trackpad') || lower.includes('touchpad'))
        return 'input-touchpad-symbolic';
    if (lower.includes('airpod') || lower.includes('headphone') || lower.includes('beats'))
        return 'audio-headphones-symbolic';
    if (lower.includes('headset'))
        return 'audio-headset-symbolic';
    return 'battery-symbolic';
}

function getBatteryIconName(capacity, status) {
    const level = Math.max(0, Math.min(100, Math.floor(capacity / 10) * 10));
    if (status === 'Full')
        return 'battery-level-100-charged-symbolic';
    if (status === 'Charging')
        return `battery-level-${level}-charging-symbolic`;
    if (capacity <= 5)
        return 'battery-level-0-symbolic';
    return `battery-level-${level}-symbolic`;
}

function discoverAppleDevices() {
    const dir = Gio.File.new_for_path(POWER_SUPPLY_DIR);
    let enumerator;
    try {
        enumerator = dir.enumerate_children(
            'standard::name,standard::symlink-target',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            null
        );
    } catch (e) {
        console.warn(`apple-battery-indicator: failed to read ${POWER_SUPPLY_DIR}: ${e.message}`);
        return [];
    }

    const devices = [];
    try {
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const name = info.get_name();
            const target = info.get_symlink_target() ?? '';
            const match = target.match(HID_PATH_RE);
            if (!match)
                continue;

            const [, bus, vendor, product] = match;
            if (vendor.toUpperCase() !== APPLE_VENDOR_ID)
                continue;

            const dirPath = GLib.build_filenamev([POWER_SUPPLY_DIR, name]);
            if (readSysfsText(dirPath, 'type') !== 'Battery')
                continue;
            if (readSysfsText(dirPath, 'scope') === 'System')
                continue;
            if (readSysfsText(dirPath, 'present') === '0')
                continue;

            const rawCapacity = readSysfsText(dirPath, 'capacity');
            const parsedCapacity = Number.parseInt(rawCapacity ?? '', 10);
            if (Number.isNaN(parsedCapacity))
                continue;

            const capacity = Math.max(0, Math.min(100, parsedCapacity));
            const status = readSysfsText(dirPath, 'status') || 'Unknown';
            const modelName = readSysfsText(dirPath, 'model_name') || name;
            const busUpper = bus.toUpperCase();
            const productUpper = product.toUpperCase();

            devices.push({
                id: name,
                modelName,
                capacity,
                status,
                connection: BUS_NAMES[busUpper] ?? `HID (${busUpper})`,
                usbId: `${APPLE_VENDOR_ID}:${productUpper}`,
            });
        }
    } finally {
        enumerator.close(null);
    }

    devices.sort((a, b) => a.modelName.localeCompare(b.modelName) || a.id.localeCompare(b.id));
    return devices;
}

const DeviceIndicator = GObject.registerClass(
class DeviceIndicator extends PanelMenu.Button {
    _init(device, onRefresh) {
        super._init(0.5, device.modelName, false);
        this._deviceId = device.id;
        this._onRefresh = onRefresh;

        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'panel-status-menu-box apple-battery-box',
        });

        this._deviceIcon = new St.Icon({
            style_class: 'system-status-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._chargingIcon = new St.Icon({
            icon_name: 'battery-level-100-charging-symbolic',
            style_class: 'system-status-icon apple-battery-charging',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });

        this._label = new St.Label({
            style_class: 'apple-battery-label',
            y_align: Clutter.ActorAlign.CENTER,
        });

        box.add_child(this._deviceIcon);
        box.add_child(this._label);
        box.add_child(this._chargingIcon);
        this.add_child(box);

        // Popup menu details
        const headerItem = new PopupMenu.PopupBaseMenuItem({reactive: false});
        this._menuTitle = new St.Label({
            style_class: 'apple-battery-menu-header',
            x_expand: true,
        });
        headerItem.add_child(this._menuTitle);
        this.menu.addMenuItem(headerItem);

        const statusItem = new PopupMenu.PopupBaseMenuItem({reactive: false});
        this._menuBatteryIcon = new St.Icon({
            style_class: 'popup-menu-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._menuStatus = new St.Label({
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        statusItem.add_child(this._menuBatteryIcon);
        statusItem.add_child(this._menuStatus);
        this.menu.addMenuItem(statusItem);

        const detailItem = new PopupMenu.PopupBaseMenuItem({reactive: false});
        this._menuDetail = new St.Label({
            style_class: 'apple-battery-menu-detail',
            x_expand: true,
        });
        detailItem.add_child(this._menuDetail);
        this.menu.addMenuItem(detailItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const refreshItem = new PopupMenu.PopupMenuItem('Refresh');
        refreshItem.connect('activate', () => this._onRefresh());
        this.menu.addMenuItem(refreshItem);

        this.update(device);
    }

    update(device) {
        const isCharging = device.status === 'Charging';
        const isLow = !isCharging && device.capacity <= LOW_BATTERY_THRESHOLD;

        this._deviceIcon.icon_name = getDeviceIconName(device.modelName);
        this._label.text = `${device.capacity}%`;

        if (isLow)
            this._label.add_style_class_name('apple-battery-low');
        else
            this._label.remove_style_class_name('apple-battery-low');

        const batteryIconName = getBatteryIconName(device.capacity, device.status);
        this._chargingIcon.visible = isCharging;
        if (isCharging)
            this._chargingIcon.icon_name = batteryIconName;

        this.accessible_name = `${device.modelName}: ${device.capacity}% (${device.status})`;
        this._menuTitle.text = device.modelName;
        this._menuBatteryIcon.icon_name = batteryIconName;
        this._menuStatus.text = `${device.capacity}% — ${device.status}`;
        this._menuDetail.text = `${device.connection} · ${device.usbId}`;
    }
});

export default class AppleBatteryExtension extends Extension {
    enable() {
        this._indicators = new Map();
        this._syncDevices();
        this._pollId = GLib.timeout_add_seconds(
            GLib.PRIORITY_LOW,
            POLL_INTERVAL_SECONDS,
            () => {
                this._syncDevices();
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    disable() {
        if (this._pollId) {
            GLib.source_remove(this._pollId);
            this._pollId = 0;
        }

        if (this._indicators) {
            for (const indicator of this._indicators.values())
                indicator.destroy();
            this._indicators.clear();
            this._indicators = null;
        }
    }

    _syncDevices() {
        const devices = discoverAppleDevices();
        const activeIds = new Set(devices.map(d => d.id));

        for (const [id, indicator] of this._indicators) {
            if (!activeIds.has(id)) {
                indicator.destroy();
                this._indicators.delete(id);
            }
        }

        for (const device of devices) {
            const existing = this._indicators.get(device.id);
            if (existing) {
                existing.update(device);
                continue;
            }

            const indicator = new DeviceIndicator(device, () => this._syncDevices());
            Main.panel.addToStatusArea(`apple-battery-${device.id}`, indicator, 0, 'right');
            this._indicators.set(device.id, indicator);
        }
    }
}
