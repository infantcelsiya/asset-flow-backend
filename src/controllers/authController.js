const crypto = require('crypto');
const env = require('../config/env');
const { sendEmail } = require('../config/mailer');
const User = require('../models/User');
const Organization = require('../models/Organization');
const Department = require('../models/Department');
const AdminInvitation = require('../models/AdminInvitation');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const {
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  hashResetToken,
} = require('../utils/tokenUtils');

const sanitizeUser = (user) => ({
  id: user._id,
  fullName: user.fullName,
  email: user.email,
  phone: user.phone,
  role: user.role,
  status: user.status,
  employeeId: user.employeeId,
  organization: user.organization
    ? {
        id: user.organization._id || user.organization,
        name: user.organization.name,
        code: user.organization.code,
        settings: user.organization.settings,
      }
    : null,
  department: user.department
    ? {
        id: user.department._id || user.department,
        name: user.department.name,
        code: user.department.code,
      }
    : null,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
});

const generateOrgCode = (name) => {
  const prefix = name
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6) || 'ORG';
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${suffix}`;
};

const adminRegister = asyncHandler(async (req, res) => {
  const {
    fullName,
    email,
    phone,
    organizationName,
    organizationCode,
    invitationCode,
    password,
  } = req.body;

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409);
  }

  let organization = null;
  let invitationRecord = await AdminInvitation.findOne({
    code: invitationCode,
    used: false,
    expiresAt: { $gt: new Date() },
  });

  if (invitationRecord) {
    if (invitationRecord.invitedEmail && invitationRecord.invitedEmail !== email) {
      throw new AppError('This invitation code is assigned to a different email address', 403);
    }
    organization = await Organization.findById(invitationRecord.organization);
    if (!organization) {
      throw new AppError('Associated organization not found', 404);
    }
  } else if (invitationCode === env.adminInvitationCode) {
    const normalizedCode = organizationCode ? organizationCode.toUpperCase() : null;
    const existingOrg = normalizedCode
      ? await Organization.findOne({ code: normalizedCode })
      : await Organization.findOne({ name: new RegExp(`^${organizationName}$`, 'i') });

    if (existingOrg) {
      const existingAdmin = await User.findOne({
        organization: existingOrg._id,
        role: 'Admin',
      });
      if (existingAdmin) {
        throw new AppError(
          'This organization already has an Admin. An Admin invitation is required.',
          403
        );
      }
      organization = existingOrg;
    } else {
      organization = await Organization.create({
        name: organizationName,
        code: normalizedCode || generateOrgCode(organizationName),
      });

      await Department.create({
        name: 'Administration',
        code: 'ADMIN',
        description: 'Default administration department',
        organization: organization._id,
      });
    }
  } else {
    throw new AppError('Invalid or expired Admin invitation code', 403);
  }

  const adminUser = await User.create({
    fullName,
    email,
    phone,
    password,
    role: 'Admin',
    organization: organization._id,
    status: 'Active',
    lastLoginAt: new Date(),
  });

  if (!organization.createdBy) {
    organization.createdBy = adminUser._id;
    await organization.save();
  }

  if (invitationRecord) {
    invitationRecord.used = true;
    invitationRecord.usedBy = adminUser._id;
    await invitationRecord.save();
  }

  const populatedUser = await User.findById(adminUser._id)
    .populate('organization', 'name code settings')
    .populate('department', 'name code');

  const token = signAuthToken(populatedUser);
  setAuthCookie(res, token, true);

  return sendSuccess(res, 201, 'Admin account created successfully', {
    user: sanitizeUser(populatedUser),
  });
});

const adminLogin = asyncHandler(async (req, res) => {
  const { email, password, rememberMe } = req.body;

  const user = await User.findOne({ email })
    .select('+password')
    .populate('organization', 'name code settings isActive')
    .populate('department', 'name code');

  if (!user || !(await user.comparePassword(password))) {
    throw new AppError('Invalid email or password', 401);
  }

  if (user.role !== 'Admin') {
    throw new AppError('Access denied. Only Admin accounts can sign in to the Admin Portal.', 403);
  }

  if (user.status !== 'Active') {
    throw new AppError('Your Admin account is inactive', 403);
  }

  if (!user.organization || !user.organization.isActive) {
    throw new AppError('Organization is inactive or unavailable', 403);
  }

  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  const token = signAuthToken(user);
  setAuthCookie(res, token, rememberMe);

  return sendSuccess(res, 200, 'Admin login successful', {
    user: sanitizeUser(user),
  });
});

const userRegister = asyncHandler(async (req, res) => {
  const {
    fullName,
    email,
    phone,
    organizationIdentifier,
    departmentId,
    departmentName,
    employeeId,
    password,
  } = req.body;

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409);
  }

  const organization = await Organization.findOne({
    isActive: true,
    $or: [
      { code: organizationIdentifier.toUpperCase() },
      { name: new RegExp(`^${organizationIdentifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    ],
  });

  if (!organization) {
    throw new AppError('Organization not found or inactive', 404);
  }

  let department = null;
  if (departmentId) {
    department = await Department.findOne({
      _id: departmentId,
      organization: organization._id,
      isActive: true,
    });
    if (!department) {
      throw new AppError('Selected department does not belong to this organization', 400);
    }
  } else if (departmentName) {
    const escaped = departmentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    department = await Department.findOne({
      organization: organization._id,
      name: new RegExp(`^${escaped}$`, 'i'),
      isActive: true,
    });
    if (!department) {
      department = await Department.create({
        name: departmentName.trim(),
        code: departmentName.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'DEPT',
        organization: organization._id,
      });
    }
  } else {
    throw new AppError('Department is required', 400);
  }

  const requireApproval = Boolean(organization.settings?.requireEmployeeApproval);
  const status = requireApproval ? 'Pending' : 'Active';

  const newUser = await User.create({
    fullName,
    email,
    phone,
    password,
    role: 'Employee',
    organization: organization._id,
    department: department._id,
    employeeId: employeeId || '',
    status,
    lastLoginAt: status === 'Active' ? new Date() : null,
  });

  const populatedUser = await User.findById(newUser._id)
    .populate('organization', 'name code settings')
    .populate('department', 'name code');

  if (status === 'Active') {
    const token = signAuthToken(populatedUser);
    setAuthCookie(res, token, false);
  }

  return sendSuccess(
    res,
    201,
    requireApproval
      ? 'Registration submitted. Your account is pending administrator approval.'
      : 'Account registered successfully',
    {
      user: sanitizeUser(populatedUser),
      pendingApproval: requireApproval,
    }
  );
});

const userLogin = asyncHandler(async (req, res) => {
  const { email, password, rememberMe } = req.body;

  const user = await User.findOne({ email })
    .select('+password')
    .populate('organization', 'name code settings isActive')
    .populate('department', 'name code');

  if (!user || !(await user.comparePassword(password))) {
    throw new AppError('Invalid email or password', 401);
  }

  if (user.role === 'Admin') {
    throw new AppError('Administrators must sign in through the Admin Portal', 403);
  }

  if (user.status === 'Pending') {
    throw new AppError('Your account is pending administrator approval', 403);
  }

  if (user.status !== 'Active') {
    throw new AppError('Your account is inactive. Please contact your administrator.', 403);
  }

  if (!user.organization || !user.organization.isActive) {
    throw new AppError('Organization is inactive or unavailable', 403);
  }

  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  const token = signAuthToken(user);
  setAuthCookie(res, token, rememberMe);

  return sendSuccess(res, 200, 'Login successful', {
    user: sanitizeUser(user),
  });
});

const logout = asyncHandler(async (req, res) => {
  clearAuthCookie(res);
  return sendSuccess(res, 200, 'Logged out successfully');
});

const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, 200, 'Authenticated user retrieved', {
    user: sanitizeUser(req.user),
  });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email });

  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = hashResetToken(rawToken);
    user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000);
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${env.clientUrl}/reset-password/${rawToken}`;
    await sendEmail({
      to: user.email,
      subject: 'AssetFlow Password Reset Request',
      text: `You requested a password reset. Open this link within 1 hour: ${resetUrl}`,
      html: `<p>You requested a password reset for your AssetFlow account.</p><p><a href="${resetUrl}">Reset Password</a> (valid for 1 hour)</p>`,
    });
  }

  return sendSuccess(
    res,
    200,
    'If an account with that email exists, a password reset link has been sent.'
  );
});

const resetPassword = asyncHandler(async (req, res) => {
  const { token } = req.params;
  const { password } = req.body;

  const hashedToken = hashResetToken(token);
  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+resetPasswordToken +resetPasswordExpires');

  if (!user) {
    throw new AppError('Password reset token is invalid or has expired', 400);
  }

  user.password = password;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  return sendSuccess(res, 200, 'Password has been reset successfully. You can now log in.');
});

const createAdminInvitation = asyncHandler(async (req, res) => {
  const { invitedEmail, expiresInDays } = req.body;
  const code = `AF-ADM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

  const invitation = await AdminInvitation.create({
    code,
    organization: req.user.organization._id,
    invitedEmail: invitedEmail || '',
    createdBy: req.user._id,
    expiresAt,
  });

  return sendSuccess(res, 201, 'Admin invitation generated', { invitation });
});

const getPublicOrganizations = asyncHandler(async (req, res) => {
  const organizations = await Organization.find({ isActive: true })
    .select('name code')
    .sort({ name: 1 })
    .lean();

  const orgIds = organizations.map((o) => o._id);
  const departments = await Department.find({
    organization: { $in: orgIds },
    isActive: true,
  })
    .select('name code organization')
    .sort({ name: 1 })
    .lean();

  const result = organizations.map((org) => ({
    id: org._id,
    name: org.name,
    code: org.code,
    departments: departments
      .filter((d) => d.organization.toString() === org._id.toString())
      .map((d) => ({ id: d._id, name: d.name, code: d.code })),
  }));

  return sendSuccess(res, 200, 'Organizations fetched', { organizations: result });
});

module.exports = {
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
  sanitizeUser,
};
