let currentDeviceId = null;
let sensorHistoryData = [];

const deviceIcons = {
    light: '💡',
    ac: '❄️',
    socket: '🔌',
    sensor: '🌡️',
    camera: '📷',
    curtain: '🪟'
};

const deviceTypeNames = {
    light: '灯',
    ac: '空调',
    socket: '插座',
    sensor: '传感器',
    camera: '摄像头',
    curtain: '窗帘'
};

fetchDevices();
fetchScenes();
fetchAlerts();
fetchHistory();
fetchRules();

setInterval(() => {
    fetchDevices();
    fetchAlerts();
    fetchHistory();
}, 2000);

async function fetchDevices() {
    const res = await fetch('/api/devices');
    const devices = await res.json();
    renderDevices(devices);
    updateSensorSelect(devices);
}

async function fetchScenes() {
    const res = await fetch('/api/scenes');
    const scenes = await res.json();
    renderScenes(scenes);
}

async function fetchAlerts() {
    const res = await fetch('/api/alerts');
    const alerts = await res.json();
    renderAlerts(alerts);
}

async function fetchHistory() {
    const res = await fetch('/api/control-history');
    const history = await res.json();
    renderHistory(history);
}

async function fetchRules() {
    const res = await fetch('/api/rules');
    const rules = await res.json();
    renderRules(rules);
}

function renderDevices(devices) {
    const grid = document.getElementById('devicesGrid');
    
    if (devices.length === 0) {
        grid.innerHTML = '<div class="empty-state">暂无设备，点击"添加设备"开始</div>';
        return;
    }
    
    grid.innerHTML = devices.map(device => `
        <div class="device-card ${device.online ? '' : 'offline'}" onclick="openControlPanel('${device.id}')">
            <div class="device-icon">${deviceIcons[device.type]}</div>
            <div class="device-name">${device.name}</div>
            <div class="device-id">${device.id}</div>
            <div class="device-status">${getStatusText(device)}</div>
        </div>
    `).join('');
}

function getStatusText(device) {
    const status = device.status;
    switch (device.type) {
        case 'light':
            return status.on 
                ? `<span class="status-on">开启 · ${status.brightness}% · ${status.color_temp}K</span>`
                : '<span class="status-off">关闭</span>';
        case 'ac':
            return status.on 
                ? `<span class="status-on">开启 · ${status.mode} · ${status.temperature}°C</span>`
                : '<span class="status-off">关闭</span>';
        case 'socket':
            return status.on 
                ? `<span class="status-on">开启 · ${status.power}W</span>`
                : '<span class="status-off">关闭</span>';
        case 'sensor':
            return `${status.temperature}°C · ${status.humidity}%`;
        case 'camera':
            return status.on 
                ? `<span class="status-on">${status.recording ? '录制中' : '待机'}</span>`
                : '<span class="status-off">关闭</span>';
        case 'curtain':
            return `位置: ${status.position}%`;
        default:
            return '';
    }
}

function renderScenes(scenes) {
    const container = document.getElementById('sceneButtons');
    container.innerHTML = Object.entries(scenes).map(([id, scene]) => `
        <button class="scene-btn" onclick="executeScene('${id}')">${scene.name}</button>
    `).join('');
}

async function executeScene(sceneId) {
    await fetch(`/api/scenes/${sceneId}/execute`, { method: 'POST' });
    fetchDevices();
}

function renderAlerts(alerts) {
    const container = document.getElementById('alertsList');
    
    if (alerts.length === 0) {
        container.innerHTML = '<div class="empty-state">暂无告警</div>';
        return;
    }
    
    container.innerHTML = alerts.map(alert => `
        <div class="alert-item ${alert.level}">
            <div><strong>${alert.device_name}</strong></div>
            <div>${alert.message}</div>
            <div class="alert-time">${formatTime(alert.time)}</div>
        </div>
    `).join('');
}

function renderHistory(history) {
    const container = document.getElementById('historyList');
    
    if (history.length === 0) {
        container.innerHTML = '<div class="empty-state">暂无控制记录</div>';
        return;
    }
    
    container.innerHTML = history.map(item => `
        <div class="history-item">
            <div class="history-device">${item.device_name}</div>
            <div class="history-command">${JSON.stringify(item.command)}</div>
            <div class="history-time">${formatTime(item.time)}</div>
        </div>
    `).join('');
}

function renderRules(rules) {
    const container = document.getElementById('rulesList');
    
    if (rules.length === 0) {
        container.innerHTML = '<div class="empty-state">暂无自动化规则</div>';
        return;
    }
    
    container.innerHTML = rules.map(rule => `
        <div class="rule-item">
            <div class="rule-content">
                <div>当 <strong>${rule.condition.device_id}</strong> 的 ${rule.condition.field} 
                ${rule.condition.operator} ${rule.condition.value}</div>
                <div>→ 执行 ${rule.action.device_id}</div>
                ${rule.last_triggered ? `<div class="history-time">上次触发: ${formatTime(rule.last_triggered)}</div>` : ''}
            </div>
            <button class="delete-btn" onclick="deleteRule(${rule.id}, event)">删除</button>
        </div>
    `).join('');
}

async function deleteRule(ruleId, event) {
    event.stopPropagation();
    if (confirm('确定删除此规则？')) {
        await fetch(`/api/rules/${ruleId}`, { method: 'DELETE' });
        fetchRules();
    }
}

function updateSensorSelect(devices) {
    const sensors = devices.filter(d => d.type === 'sensor');
    const select = document.getElementById('sensorSelect');
    const currentValue = select.value;
    
    select.innerHTML = sensors.map(s => 
        `<option value="${s.id}">${s.name}</option>`
    ).join('');
    
    if (sensors.length > 0 && !sensors.find(s => s.id === currentValue)) {
        select.value = currentValue;
    }
    
    drawChart();
}

async function drawChart() {
    const sensorId = document.getElementById('sensorSelect').value;
    if (!sensorId) return;
    
    const res = await fetch(`/api/devices/${sensorId}/history`);
    sensorHistoryData = await res.json();
    
    const canvas = document.getElementById('trendChart');
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    ctx.scale(2, 2);
    
    ctx.clearRect(0, 0, rect.width, rect.height);
    
    if (sensorHistoryData.length === 0) {
        ctx.fillStyle = '#aaa';
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('暂无数据', rect.width / 2, rect.height / 2);
        return;
    }
    
    const data = sensorHistoryData.slice(-20);
    const temps = data.map(d => d.data.temperature);
    const humids = data.map(d => d.data.humidity);
    const maxTemp = Math.max(...temps) + 2;
    const minTemp = Math.min(...temps) - 2;
    const maxHumid = Math.max(...humids) + 5;
    const minHumid = Math.min(...humids) - 5;
    
    const padding = 30;
    const chartWidth = rect.width - padding * 2;
    const chartHeight = rect.height - padding * 2;
    
    ctx.strokeStyle = '#eee';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
        const y = padding + (chartHeight / 4) * i;
        ctx.beginPath();
        ctx.moveTo(padding, y);
        ctx.lineTo(padding + chartWidth, y);
        ctx.stroke();
    }
    
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.forEach((d, i) => {
        const x = padding + (chartWidth / (data.length - 1)) * i;
        const y = padding + chartHeight - ((d.data.temperature - minTemp) / (maxTemp - minTemp)) * chartHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();
    
    ctx.fillStyle = '#e74c3c';
    data.forEach((d, i) => {
        const x = padding + (chartWidth / (data.length - 1)) * i;
        const y = padding + chartHeight - ((d.data.temperature - minTemp) / (maxTemp - minTemp)) * chartHeight;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
    });
    
    ctx.strokeStyle = '#3498db';
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.forEach((d, i) => {
        const x = padding + (chartWidth / (data.length - 1)) * i;
        const y = padding + chartHeight - ((d.data.humidity - minHumid) / (maxHumid - minHumid)) * chartHeight;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();
    
    ctx.fillStyle = '#3498db';
    data.forEach((d, i) => {
        const x = padding + (chartWidth / (data.length - 1)) * i;
        const y = padding + chartHeight - ((d.data.humidity - minHumid) / (maxHumid - minHumid)) * chartHeight;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
    });
    
    ctx.fillStyle = '#666';
    ctx.font = '10px sans-serif';
    ctx.fillText('温度', 20, 15);
    ctx.fillStyle = '#e74c3c';
    ctx.fillRect(50, 10, 12, 12);
    
    ctx.fillStyle = '#666';
    ctx.fillText('湿度', 80, 15);
    ctx.fillStyle = '#3498db';
    ctx.fillRect(110, 10, 12, 12);
}

function showAddDeviceModal() {
    document.getElementById('deviceModal').classList.add('show');
}

function showAddRuleModal() {
    updateRuleDeviceSelects();
    document.getElementById('ruleModal').classList.add('show');
}

async function updateRuleDeviceSelects() {
    const res = await fetch('/api/devices');
    const devices = await res.json();
    
    const triggerSelect = document.getElementById('triggerDevice');
    const actionSelect = document.getElementById('actionDevice');
    
    const sensors = devices.filter(d => d.type === 'sensor');
    const controllable = devices.filter(d => d.type !== 'sensor');
    
    triggerSelect.innerHTML = sensors.map(s => 
        `<option value="${s.id}">${s.name}</option>`
    ).join('');
    
    actionSelect.innerHTML = controllable.map(d => 
        `<option value="${d.id}">${d.name}</option>`
    ).join('');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('show');
}

async function addDevice(event) {
    event.preventDefault();
    const device = {
        id: document.getElementById('deviceId').value,
        name: document.getElementById('deviceName').value,
        type: document.getElementById('deviceType').value
    };
    
    await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(device)
    });
    
    closeModal('deviceModal');
    fetchDevices();
}

async function addRule(event) {
    event.preventDefault();
    const rule = {
        condition: {
            device_id: document.getElementById('triggerDevice').value,
            field: document.getElementById('triggerField').value,
            operator: document.getElementById('triggerOperator').value,
            value: parseFloat(document.getElementById('triggerValue').value)
        },
        action: {
            device_id: document.getElementById('actionDevice').value,
            command: JSON.parse(document.getElementById('actionCommand').value)
        }
    };
    
    await fetch('/api/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rule)
    });
    
    closeModal('ruleModal');
    fetchRules();
}

async function openControlPanel(deviceId) {
    currentDeviceId = deviceId;
    const res = await fetch('/api/devices');
    const devices = await res.json();
    const device = devices.find(d => d.id === deviceId);
    
    const panel = document.getElementById('controlPanel');
    panel.innerHTML = renderControlPanel(device);
    
    document.getElementById('controlModal').classList.add('show');
}

function renderControlPanel(device) {
    const status = device.status;
    let html = `<h4>${device.name} (${deviceTypeNames[device.type]})</h4>`;
    
    switch (device.type) {
        case 'light':
            html += `
                <div class="control-group">
                    <label>开关</label>
                    <label class="switch">
                        <input type="checkbox" ${status.on ? 'checked' : ''} onchange="sendControl({on: this.checked})">
                        <span class="slider"></span>
                    </label>
                </div>
                <div class="control-group">
                    <label>亮度</label>
                    <input type="range" min="0" max="100" value="${status.brightness}" 
                        onchange="sendControl({brightness: parseInt(this.value)})">
                    <div class="value-display">${status.brightness}%</div>
                </div>
                <div class="control-group">
                    <label>色温</label>
                    <input type="range" min="2700" max="6500" value="${status.color_temp}" 
                        onchange="sendControl({color_temp: parseInt(this.value)})">
                    <div class="value-display">${status.color_temp}K</div>
                </div>
            `;
            break;
        case 'ac':
            html += `
                <div class="control-group">
                    <label>开关</label>
                    <label class="switch">
                        <input type="checkbox" ${status.on ? 'checked' : ''} onchange="sendControl({on: this.checked})">
                        <span class="slider"></span>
                    </label>
                </div>
                <div class="control-group">
                    <label>模式</label>
                    <select onchange="sendControl({mode: this.value})">
                        <option value="cool" ${status.mode === 'cool' ? 'selected' : ''}>制冷</option>
                        <option value="heat" ${status.mode === 'heat' ? 'selected' : ''}>制热</option>
                        <option value="auto" ${status.mode === 'auto' ? 'selected' : ''}>自动</option>
                    </select>
                </div>
                <div class="control-group">
                    <label>温度</label>
                    <input type="range" min="16" max="30" value="${status.temperature}" 
                        onchange="sendControl({temperature: parseInt(this.value)})">
                    <div class="value-display">${status.temperature}°C</div>
                </div>
            `;
            break;
        case 'socket':
            html += `
                <div class="control-group">
                    <label>开关</label>
                    <label class="switch">
                        <input type="checkbox" ${status.on ? 'checked' : ''} onchange="sendControl({on: this.checked})">
                        <span class="slider"></span>
                    </label>
                </div>
            `;
            break;
        case 'sensor':
            html += `
                <div class="control-group">
                    <label>温度: ${status.temperature}°C</label>
                </div>
                <div class="control-group">
                    <label>湿度: ${status.humidity}%</label>
                </div>
                <p style="color: #888; font-size: 13px;">传感器为只读设备</p>
            `;
            break;
        case 'camera':
            html += `
                <div class="control-group">
                    <label>开关</label>
                    <label class="switch">
                        <input type="checkbox" ${status.on ? 'checked' : ''} onchange="sendControl({on: this.checked})">
                        <span class="slider"></span>
                    </label>
                </div>
                <div class="control-group">
                    <label>录制</label>
                    <label class="switch">
                        <input type="checkbox" ${status.recording ? 'checked' : ''} onchange="sendControl({recording: this.checked})">
                        <span class="slider"></span>
                    </label>
                </div>
            `;
            break;
        case 'curtain':
            html += `
                <div class="control-group">
                    <label>位置</label>
                    <input type="range" min="0" max="100" value="${status.position}" 
                        onchange="sendControl({position: parseInt(this.value)})">
                    <div class="value-display">${status.position}%</div>
                </div>
            `;
            break;
    }
    
    html += `
        <button class="delete-device" onclick="deleteDevice('${device.id}')">删除设备</button>
    `;
    
    return html;
}

async function sendControl(command) {
    await fetch(`/api/devices/${currentDeviceId}/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command)
    });
    fetchDevices();
    fetchHistory();
}

async function deleteDevice(deviceId) {
    if (confirm('确定删除此设备？')) {
        await fetch(`/api/devices/${deviceId}`, { method: 'DELETE' });
        closeModal('controlModal');
        fetchDevices();
    }
}

function formatTime(timeStr) {
    const date = new Date(timeStr);
    return date.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}
