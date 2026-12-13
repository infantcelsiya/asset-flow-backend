const { z } = require('zod');

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long');

const adminRegisterSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    email: z.string().trim().email('Valid work email is required').toLowerCase(),
    phone: z.string().trim().min(7, 'Phone number is required').max(25),
    organizationName: z.string().trim().min(2, 'Organization name is required').max(120),
    organizationCode: z.string().trim().max(30).optional().default(''),
    invitationCode: z.string().trim().min(4, 'Admin invitation code is required'),
    password: passwordSchema,
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
});

const userRegisterSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    phone: z.string().trim().min(7, 'Phone number is required').max(25),
    organizationIdentifier: z.string().trim().min(2, 'Organization name or code is required'),
    departmentId: z.string().trim().optional().default(''),
    departmentName: z.string().trim().max(100).optional().default(''),
    employeeId: z.string().trim().max(50).optional().default(''),
    password: passwordSchema,
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
    }),
  })
  .refine((data) => Boolean(data.departmentId || data.departmentName), {
    message: 'Department is required',
    path: ['departmentName'],
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
});

const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const createInvitationSchema = z.object({
  invitedEmail: z.string().trim().email().toLowerCase().optional().or(z.literal('')),
  expiresInDays: z.number().int().min(1).max(30).optional().default(7),
});

module.exports = {
  adminRegisterSchema,
  loginSchema,
  userRegisterSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  createInvitationSchema,
};
