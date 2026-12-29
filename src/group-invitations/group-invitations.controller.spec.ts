import { GroupInvitationsController } from './group-invitations.controller';
import { GroupInvitationsService } from './group-invitations.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

const USER: AuthenticatedUser = {
  userId: 'user-1',
  email: 'ana@example.com',
  displayName: null,
  authMethod: 'keycloak',
};

describe('GroupInvitationsController', () => {
  let service: Record<
    'create' | 'search' | 'revoke' | 'preview' | 'accept',
    jest.Mock
  >;
  let controller: GroupInvitationsController;

  beforeEach(() => {
    service = {
      create: jest.fn(),
      search: jest.fn(),
      revoke: jest.fn(),
      preview: jest.fn(),
      accept: jest.fn(),
    };
    controller = new GroupInvitationsController(
      service as unknown as GroupInvitationsService,
    );
  });

  it('create/search/revoke delegan con el userId del token', async () => {
    await controller.create(USER, 'g1', { email: 'b@x.com' });
    expect(service.create).toHaveBeenCalledWith('user-1', 'g1', {
      email: 'b@x.com',
    });

    await controller.search(USER, 'g1', { page: 1 });
    expect(service.search).toHaveBeenCalledWith('user-1', 'g1', { page: 1 });

    await controller.revoke(USER, 'g1', 'inv-1');
    expect(service.revoke).toHaveBeenCalledWith('user-1', 'g1', 'inv-1');
  });

  it('preview y accept usan userId y email del token, nunca del request', async () => {
    await controller.preview(USER, 'tok');
    expect(service.preview).toHaveBeenCalledWith('ana@example.com', 'tok');

    await controller.accept(USER, 'tok');
    expect(service.accept).toHaveBeenCalledWith(
      'user-1',
      'ana@example.com',
      'tok',
    );
  });
});
