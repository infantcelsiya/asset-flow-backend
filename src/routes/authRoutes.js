const express = require('express');
const {
  adminRegister,
  adminLogin,
  userRegister,
  userLogin,
  logout,
  getMe,
  forgotPassword,
  resetPassword,
  createAdminInvitation,
  getPublicOrganizations,
} = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { authRateLimiter } = require('../middleware/rateLimitMiddleware');
const {
  adminRegisterSchema,
  loginSchema,
  userRegisterSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  createInvitationSchema,
} = require('../validators/authValidator');

const router = express.Router();

router.get('/organizations/public', getPublicOrganizations);

router.post('/admin/register', authRateLimiter, validate(adminRegisterSchema), adminRegister);
router.post('/admin/login', authRateLimiter, validate(loginSchema), adminLogin);
router.post(
  '/admin/invitations',
  authenticate,
  authorizeRoles('Admin'),
  validate(createInvitationSchema),
  createAdminInvitation
);

router.post('/register', authRateLimiter, validate(userRegisterSchema), userRegister);
router.post('/login', authRateLimiter, validate(loginSchema), userLogin);

router.post('/logout', logout);
router.get('/me', authenticate, getMe);
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password/:token', authRateLimiter, validate(resetPasswordSchema), resetPassword);

module.exports = router;
