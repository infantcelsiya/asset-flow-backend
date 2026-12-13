
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const path = require('path');

const env = require('./config/env');
const { sendSuccess } = require('./utils/apiResponse');
const {
  notFoundHandler,
  errorHandler
} = require('./middleware/errorMiddleware');

// Import routes
const authRoutes = require('./routes/authRoutes');
const orgRoutes = require('./routes/orgRoutes');
const assetRoutes = require('./routes/assetRoutes');
const allocationRoutes = require('./routes/allocationRoutes');
const transferRoutes = require('./routes/transferRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const maintenanceRoutes = require('./routes/maintenanceRoutes');
const auditRoutes = require('./routes/auditRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const reportRoutes = require('./routes/reportRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();

// Trust Render proxy
app.set('trust proxy', 1);

// ========================================
// 1. SECURITY MIDDLEWARE
// ========================================

app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin'
    }
  })
);

// ========================================
// 2. CORS CONFIGURATION
// ========================================

// Read frontend URLs from environment variables
const allowedOrigins = (env.clientUrl || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

// Allow local development URLs
if (env.nodeEnv !== 'production') {
  allowedOrigins.push(
    'http://localhost:5173',
    'http://127.0.0.1:5173'
  );
}

const corsOptions = {
  origin: (origin, callback) => {

    // Allow requests without an Origin header
    // (health checks and server-to-server requests)
    if (!origin) {
      return callback(null, true);
    }

    const normalizedOrigin = origin.replace(/\/+$/, '');

    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    console.error('CORS blocked origin:', origin);
    console.log('Allowed origins:', allowedOrigins);

    return callback(new Error('Not allowed by CORS'));
  },

  credentials: true,

  methods: [
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS'
  ],

  allowedHeaders: [
    'Content-Type',
    'Authorization'
  ],

  optionsSuccessStatus: 204
};

// Apply CORS before API routes
app.use(cors(corsOptions));

// ========================================
// 3. BODY PARSING MIDDLEWARE
// ========================================

app.use(express.json({
  limit: '10mb'
}));

app.use(express.urlencoded({
  extended: true,
  limit: '10mb'
}));

app.use(cookieParser());

// ========================================
// 4. LOGGING MIDDLEWARE
// ========================================

if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

// ========================================
// 5. STATIC FILES
// ========================================

app.use(
  '/uploads',
  express.static(path.join(process.cwd(), 'uploads'))
);

// ========================================
// 6. HEALTH CHECK ROUTE
// ========================================

app.get('/api/health', (req, res) => {
  return sendSuccess(
    res,
    200,
    'AssetFlow API is healthy',
    {
      status: 'ok',
      environment: env.nodeEnv,
      timestamp: new Date().toISOString()
    }
  );
});

// ========================================
// 7. API ROUTES
// ========================================

app.use('/api/auth', authRoutes);

app.use('/api/org', orgRoutes);

app.use('/api/assets', assetRoutes);

app.use('/api/allocations', allocationRoutes);

app.use('/api/transfers', transferRoutes);

app.use('/api/bookings', bookingRoutes);

app.use('/api/maintenance', maintenanceRoutes);

app.use('/api/audits', auditRoutes);

app.use('/api/dashboard', dashboardRoutes);

app.use('/api/reports', reportRoutes);

app.use('/api', notificationRoutes);

// ========================================
// 8. 404 HANDLER
// ========================================

app.use(notFoundHandler);

// ========================================
// 9. GLOBAL ERROR HANDLER
// ========================================

app.use(errorHandler);

// ========================================
// 10. EXPORT APP
// ========================================

module.exports = app;
