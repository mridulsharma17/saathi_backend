import { Router } from 'express';
import { handleChat, handleInactivityCheckin } from '../controllers/aiController.js';

const router = Router();

// Endpoint 1: POST /api/chat
router.post('/chat', handleChat);

// Endpoint 2: POST /api/inactivity-checkin
router.post('/inactivity-checkin', handleInactivityCheckin);

export default router;

