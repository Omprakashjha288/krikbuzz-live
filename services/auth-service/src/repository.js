'use strict';

const { models, auth, constants } = require('@krikbuzz/shared');

const defaultUserRepository = {
  async findByEmail(email, includePassword = false) {
    const query = models.User.findOne({ email });
    if (includePassword) query.select('+passwordHash');
    return query.exec();
  },
  async findById(id) {
    return models.User.findById(id).exec();
  },
  async create(data) {
    return models.User.create(data);
  },
  async updateLastLogin(id) {
    return models.User.findByIdAndUpdate(id, { lastLoginAt: new Date() }, { new: true }).exec();
  },
  async list({ page = 1, limit = 25, search = '' }) {
    const filter = search
      ? {
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { email: { $regex: search, $options: 'i' } },
          ],
        }
      : {};
    const skip = (page - 1) * limit;
    const [users, total] = await Promise.all([
      models.User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
      models.User.countDocuments(filter),
    ]);
    return { users, total, page, limit };
  },
  async updateRole(id, role) {
    return models.User.findByIdAndUpdate(id, { role }, { new: true }).exec();
  },
  async updateStatus(id, isActive) {
    return models.User.findByIdAndUpdate(id, { isActive }, { new: true }).exec();
  },
  async ensureAdminSeed(logger) {
    const email = process.env.SEED_ADMIN_EMAIL;
    const password = process.env.SEED_ADMIN_PASSWORD;
    const name = process.env.SEED_ADMIN_NAME || 'Krikbuzz Admin';
    if (!email || !password) return;

    const normalized = email.trim().toLowerCase();
    const existing = await models.User.findOne({ email: normalized });
    if (!existing) {
      const passwordHash = await auth.hashPassword(password);
      await models.User.create({
        name,
        email: normalized,
        passwordHash,
        role: constants.ROLES.ADMIN,
      });
      if (logger) logger.info('Seeded initial admin account', { email: normalized });
    }
  },
};

module.exports = { defaultUserRepository };

