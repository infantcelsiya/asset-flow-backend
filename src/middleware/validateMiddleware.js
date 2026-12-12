const { AppError } = require('../utils/apiResponse');

const validate = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    const errors = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return next(new AppError(errors[0]?.message || 'Validation failed', 400, errors));
  }
  req[source] = result.data;
  next();
};

module.exports = { validate };
