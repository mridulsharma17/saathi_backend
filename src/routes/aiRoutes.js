import { Router } from 'express';
import { handleChat, handleInactivityCheckin, handleKeysStatus } from '../controllers/aiController.js';

const router = Router();

// Endpoint 1: POST /api/chat
router.post('/chat', handleChat);

// Endpoint 2: POST /api/inactivity-checkin
router.post('/inactivity-checkin', handleInactivityCheckin);

// Endpoint 3: GET /api/keys-status (and alias /check-keys)
router.get('/keys-status', handleKeysStatus);
router.get('/check-keys', handleKeysStatus);

export default router;

