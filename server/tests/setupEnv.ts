// Runs before every test file. Must be set before importing src/config.ts.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test.db';
process.env.DATABASE_PROVIDER = 'sqlite';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.APP_URL = 'http://localhost:5173';
process.env.EMAIL_MODE = 'console';
process.env.RATE_LIMITS_ENABLED = 'false';
process.env.COOKIE_SECURE = 'false';
process.env.SERVE_CLIENT = 'false';
process.env.UPLOAD_DIR = './tests/.tmp/uploads';
process.env.LOGIN_LOCK_THRESHOLD = '5';
process.env.LOGIN_LOCK_MINUTES = '15';
