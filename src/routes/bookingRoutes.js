const express = require('express');
const {
  createBooking,
  listBookings,
  rescheduleBooking,
  cancelBooking,
} = require('../controllers/bookingController');
const { authenticate } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  createBookingSchema,
  rescheduleBookingSchema,
} = require('../validators/operationsValidator');

const router = express.Router();

router.use(authenticate);

router.get('/', listBookings);
router.post('/', validate(createBookingSchema), createBooking);
router.put('/:id/reschedule', validate(rescheduleBookingSchema), rescheduleBooking);
router.post('/:id/cancel', cancelBooking);

module.exports = router;
