
const express = require('express');

// Import registration and login controllers
const {
    registerCustomer,
    registerVendor,
    registerArchitect,
    login,
    getMe,
    changePassword,
    requestPasswordReset,
    resetPassword
} = require('../controllers/authController');

// Import authentication middleware from the correct file
const {
    authenticateToken
} = require('../middleware/authMiddleware');

// Create Express router
const router = express.Router();

// Customer registration
router.post('/register/customer', registerCustomer);

// Vendor registration
router.post('/register/vendor', registerVendor);

// Architect registration
router.post('/register/architect', registerArchitect);

// Login
router.post('/login', login);

// Get currently authenticated user
router.get('/me', authenticateToken, getMe);

// Change password for authenticated user
router.put('/change-password', authenticateToken, changePassword);


// Customer forgot-password request
router.post('/forgot-password', requestPasswordReset);

// Customer reset-password submission
router.post('/reset-password', resetPassword);

// Export router
module.exports = router;
