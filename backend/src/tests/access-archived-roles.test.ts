import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { PERMISSIONS } from '@config/constants';
import { User } from '@database/models';
import { revokeSessionCache } from '@middlewares/auth.middleware';
import { errorHandler } from '@middlewares/error.middleware';
import { accessService } from '@modules/access/access.service';
import accessRoutes from '@modules/access/access.routes';
import { signAccessToken } from '@shared/utils/jwt';

test('el filtro de roles archivados se aplica solo al catálogo del superadmin', async (t) => {
  const adminId = 9016;
  const staffId = 9017;
  t.mock.method(User, 'findByPk', async (id: number) => User.build({ id, status: 'ACTIVE', tokenVersion: 0, isSuperAdmin: id === adminId }));
  const list = t.mock.method(accessService, 'listRoles', async () => []);

  const app = express();
  app.use('/access', accessRoutes);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => server.once('listening', resolve).once('error', reject));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    revokeSessionCache(adminId);
    revokeSessionCache(staffId);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const read = (sub: number, query = '') => fetch(`http://127.0.0.1:${address.port}/access/roles${query}`, {
    headers: {
      authorization: `Bearer ${signAccessToken({ sub, email: 'access@example.test', roles: [], permissions: [PERMISSIONS.USER_READ], branchIds: [1], tv: 0, isSuperAdmin: sub === adminId })}`,
    },
  });

  assert.equal((await read(adminId)).status, 200);
  assert.equal((await read(adminId, '?includeArchived=true')).status, 200);
  assert.equal((await read(adminId, '?includeArchived=false')).status, 200);
  assert.equal((await read(staffId, '?includeArchived=true')).status, 200);
  assert.deepEqual(list.mock.calls.map(({ arguments: args }) => args), [[false], [true], [false], [false]]);
});
