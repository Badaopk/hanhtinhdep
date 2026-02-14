// =================================================================
// --- SERVER TRUNG TÂM: HÀNH TINH MƠ ƯỚC (ULTIMATE MASTER 2026) ---
// =================================================================
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require("socket.io");
const session = require('express-session');
const bcrypt = require('bcrypt');

// --- 1. IMPORT DỮ LIỆU & LOGIC ---
const { tests, maths } = require('./question-data.js');
const MonopolyGame = require('./monopoly-logic.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

// --- 2. CẤU HÌNH MIDDLEWARE ---
const sessionMiddleware = session({
    secret: 'hanh-tinh-mo-uoc-vinh-cuu-merged-2026',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 } 
});
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);
app.use(express.json());
app.use(express.static(__dirname));

// --- 3. CƠ SỞ DỮ LIỆU & TRẠNG THÁI ---
const users = {};
const saltRounds = 10;
let maintenanceMode = false;

const waitingPlayers = { chess: null, caro: null };
const mathWaitingPlayers = {};
const gameRooms = {};       
const monopolyGames = {};   
const monopolyQueue = []; 

// --- 4. HỆ THỐNG NHIỆM VỤ & ADMIN ---
async function initAdmin() {
    try {
        if (!users['Admin']) {
            const adminPass = await bcrypt.hash("Quoc2007@", saltRounds);
            users['Admin'] = { 
                username: 'Admin', password: adminPass, role: 'admin',
                progress: { 
                    chessLevel: 100, caroLevel: 100, shapeLevel: 50, buildLevel: 100,
                    detectiveLevel: 100, memoryLevel: 60, score: 999999 
                },
                history: [], quests: []
            };
            console.log("✅ [SYSTEM] Master Admin Ready!");
        }
    } catch (e) { console.error(e); }
}
initAdmin();

function generateDailyQuests() {
    return [
        { id: 'q1', description: 'Thắng 1 trận Cờ Vua', target_count: 1, progress: 0, reward_points: 100, expires_at: Date.now() + 86400000 },
        { id: 'q2', description: 'Hoàn thành 2 Bài Kiểm Tra', target_count: 2, progress: 0, reward_points: 150, expires_at: Date.now() + 86400000 },
        { id: 'q3', description: 'Tìm ra điểm khác biệt (Thám tử)', target_count: 1, progress: 0, reward_points: 80, expires_at: Date.now() + 86400000 }
    ];
}

function updateQuestProgress(username, keyword) {
    const user = users[username];
    if (!user || !user.quests) return;
    const quest = user.quests.find(q => q.description.toLowerCase().includes(keyword.toLowerCase()));
    if (quest && quest.progress < quest.target_count) {
        quest.progress++;
        if (quest.progress === quest.target_count) {
            user.progress.score += quest.reward_points;
            user.history.unshift({ activity: `Xong nhiệm vụ: ${quest.description}`, timestamp: Date.now() });
        }
    }
}

// --- 5. API ROUTES: XÁC THỰC, TIẾN ĐỘ & BẢNG XẾP HẠNG ---

app.post('/api/register/parent', async (req, res) => {
    const { username, password } = req.body;
    if (users[username]) return res.status(400).json({ message: 'Tên đã tồn tại.' });
    const hashedPassword = await bcrypt.hash(password, saltRounds);
    const parentCode = `PH${Date.now().toString().slice(-6)}`;
    users[username] = { username, password: hashedPassword, role: 'parent', parentCode, children: [] };
    res.json({ message: `Đăng ký thành công! Mã: <strong>${parentCode}</strong>` });
});

app.post('/api/register/child', async (req, res) => {
    const { username, password, parentCode } = req.body;
    const parent = Object.values(users).find(u => u.role === 'parent' && u.parentCode === parentCode);
    if (!parent) return res.status(400).json({ message: 'Mã phụ huynh sai.' });
    const hashedPassword = await bcrypt.hash(password, saltRounds);
    users[username] = { 
        username, password: hashedPassword, role: 'child', parent: parent.username, history: [],
        progress: { chessLevel: 1, caroLevel: 1, shapeLevel: 1, buildLevel: 1, detectiveLevel: 1, score: 0 },
        quests: generateDailyQuests()
    };
    parent.children.push(username);
    res.json({ message: 'Tạo tài khoản thành công!' });
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (maintenanceMode && username !== 'Admin') return res.status(503).json({ message: 'Bảo trì.' });
    const user = users[username];
    if (!user || !await bcrypt.compare(password, user.password)) return res.status(401).json({ message: 'Sai thông tin.' });
    req.session.user = { username: user.username, role: user.role };
    res.json({ message: 'Chào mừng trở lại!', user: { username: user.username, role: user.role } });
});

app.get('/api/me', (req, res) => {
    if (req.session.user) {
        const user = users[req.session.user.username];
        res.json({ username: user.username, role: user.role, score: user.progress?.score || 0 });
    } else res.status(401).end();
});

app.get('/api/user/progress', (req, res) => {
    if (!req.session.user) return res.status(401).end();
    res.json(users[req.session.user.username].progress);
});

app.get('/api/leaderboard', (req, res) => {
    const lb = Object.values(users).filter(u => u.role === 'child')
        .map(u => ({ username: u.username, score: u.progress.score, chessLevel: u.progress.chessLevel }))
        .sort((a,b) => b.score - a.score).slice(0, 10);
    res.json(lb);
});

app.get('/api/quests/my-quests', (req, res) => {
    if (!req.session.user) return res.status(401).end();
    res.json({ quests: users[req.session.user.username].quests || [] });
});

// --- 6. API ROUTES: WIN LOGIC ---
app.post('/api/game/chess-win-level', (req, res) => {
    const user = users[req.session.user?.username];
    const { playedLevel } = req.body;
    if (!user) return res.status(401).end();
    if (parseInt(playedLevel) === user.progress.chessLevel && user.progress.chessLevel < 100) {
        user.progress.chessLevel++;
        user.progress.score += 50;
        updateQuestProgress(user.username, 'Cờ Vua');
    }
    res.json({ success: true, newLevel: user.progress.chessLevel });
});

app.post('/api/game/detective-win', (req, res) => {
    const user = users[req.session.user?.username];
    if (!user) return res.status(401).end();
    if (user.progress.detectiveLevel < 100) user.progress.detectiveLevel++;
    user.progress.score += 25;
    updateQuestProgress(user.username, 'Thám tử');
    res.json({ newLevel: user.progress.detectiveLevel });
});

// --- 7. SOCKET.IO: MULTIPLAYER GAMES ---
io.on('connection', (socket) => {
    const username = socket.request.session.user?.username || `Khách_${socket.id.slice(0,4)}`;

    // --- MONOPOLY ---
    socket.on('findMonopolyMatch', () => {
        if (!monopolyQueue.includes(socket.id)) monopolyQueue.push(socket.id);
        if (monopolyQueue.length >= 2) {
            const p1 = monopolyQueue.shift(); const p2 = monopolyQueue.shift();
            const roomId = `AUTO_${Date.now()}`;
            const game = new MonopolyGame(roomId);
            monopolyGames[roomId] = game;
            [p1, p2].forEach(sid => {
                const s = io.sockets.sockets.get(sid);
                if (s) { s.join(roomId); game.addPlayer(sid, s.request.session.user?.username || "Bạn"); }
            });
            io.to(roomId).emit('monopolyUpdate', { players: game.players, roomId });
        }
    });

    socket.on('createMonopolyRoom', () => {
        const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
        monopolyGames[roomId] = new MonopolyGame(roomId);
        socket.join(roomId);
        monopolyGames[roomId].addPlayer(socket.id, username);
        socket.emit('roomCreated', roomId);
        socket.emit('monopolyUpdate', { players: monopolyGames[roomId].players, roomId });
    });

    socket.on('joinMonopolyRoom', (roomId) => {
        const game = monopolyGames[roomId];
        if (game && game.players.length < 4) {
            socket.join(roomId); game.addPlayer(socket.id, username);
            io.to(roomId).emit('monopolyUpdate', { players: game.players, roomId });
        }
    });

    // --- CHESS GROUPS ---
    socket.on('createChessRoom', () => {
        const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
        socket.join(roomId); socket.emit('roomCreated', roomId);
    });

    socket.on('joinChessRoom', (roomId) => {
        const room = io.sockets.adapter.rooms.get(roomId);
        if (room && room.size === 1) {
            socket.join(roomId);
            io.to(roomId).emit('matchFound', { room: roomId, role: 'b' });
        }
    });

    // --- GLOBAL MATCHMAKING ---
    socket.on('findMatch', (gameType) => {
        if (waitingPlayers[gameType]) {
            const opp = waitingPlayers[gameType]; waitingPlayers[gameType] = null;
            const room = `${gameType}_${Date.now()}`;
            socket.join(room); opp.join(room);
            io.to(socket.id).emit('matchFound', { room, role: 'w' });
            io.to(opp.id).emit('matchFound', { room, role: 'b' });
        } else waitingPlayers[gameType] = socket;
    });

    socket.on('move', (data) => socket.to(data.room).emit('opponentMove', data.move));

    socket.on('disconnecting', () => {
        const idx = monopolyQueue.indexOf(socket.id);
        if (idx > -1) monopolyQueue.splice(idx, 1);
        for (const room of socket.rooms) { if (room !== socket.id) socket.to(room).emit('opponentLeft'); }
    });
});

server.listen(PORT, () => { console.log(`🚀 MASTER SERVER ULTIMATE 2026 TẠI CỔNG ${PORT}`); });