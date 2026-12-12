const nodemailer = require('nodemailer');
const env = require('./env');

let transporter = null;

const getTransporter = () => {
  if (transporter) return transporter;

  if (env.email.host && env.email.user && env.email.password) {
    transporter = nodemailer.createTransport({
      host: env.email.host,
      port: env.email.port,
      secure: env.email.port === 465,
      auth: {
        user: env.email.user,
        pass: env.email.password,
      },
    });
  }
  return transporter;
};

const sendEmail = async ({ to, subject, html, text }) => {
  const mailer = getTransporter();
  if (!mailer) {
    if (env.nodeEnv !== 'test') {
      console.log(`[Email Dev Fallback] To: ${to} | Subject: ${subject}`);
      if (text) console.log(`[Email Dev Fallback] Body: ${text}`);
    }
    return { mocked: true };
  }

  return mailer.sendMail({
    from: env.email.from,
    to,
    subject,
    html,
    text,
  });
};

module.exports = { sendEmail };
