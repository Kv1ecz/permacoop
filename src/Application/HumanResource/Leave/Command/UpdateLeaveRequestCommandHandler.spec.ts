/**
 * T3 de Verificação e Validação (PUCRS): testes UNITÁRIOS da edição de um
 * pedido de licença (jornada "pedir, corrigir e ter aprovado um pedido de licença").
 *
 * O UpdateLeaveRequestCommandHandler não tinha nenhum teste no projeto original.
 * Os casos vêm de uma tabela de decisão com três condições:
 *   C1 o pedido existe?  C2 quem edita é o dono?  C3 o status ainda é PENDING?
 *
 *   | Caso | C1  | C2  | C3        | Resultado esperado                          |
 *   |------|-----|-----|-----------|---------------------------------------------|
 *   | U1   | não | -   | -         | LeaveRequestNotFoundException, nada salvo   |
 *   | U2   | sim | não | -         | LeaveRequestCantBeUpdatedException          |
 *   | U3   | sim | sim | PENDING   | pedido atualizado e salvo, retorna o id     |
 *   | U4   | sim | sim | ACCEPTED  | LeaveRequestCantBeUpdatedException (*)      |
 *   | U5   | sim | sim | REFUSED   | LeaveRequestCantBeUpdatedException (*)      |
 *
 * (*) A interface só mostra o botão "Modifier" quando o pedido está PENDING
 * (GetLeaveRequestController.canEdit), mas o handler não repete essa regra.
 * U4 e U5 falham de propósito: são os testes que revelam o DEFEITO-01 do relatório.
 */
import { mock, instance, when, verify, anything } from 'ts-mockito';
import { UpdateLeaveRequestCommandHandler } from './UpdateLeaveRequestCommandHandler';
import { UpdateLeaveRequestCommand } from './UpdateLeaveRequestCommand';
import { User } from 'src/Domain/HumanResource/User/User.entity';
import {
  LeaveRequest,
  Status,
  Type
} from 'src/Domain/HumanResource/Leave/LeaveRequest.entity';
import { LeaveRequestRepository } from 'src/Infrastructure/HumanResource/Leave/Repository/LeaveRequestRepository';
import { DoesLeaveRequestBelongToUser } from 'src/Domain/HumanResource/Leave/Specification/DoesLeaveRequestBelongToUser';
import { LeaveRequestNotFoundException } from 'src/Domain/HumanResource/Leave/Exception/LeaveRequestNotFoundException';
import { LeaveRequestCantBeUpdatedException } from 'src/Domain/HumanResource/Leave/Exception/LeaveRequestCantBeUpdatedException';

const ID = 'cfdd06eb-cd71-44b9-82c6-46110b30ce05';

describe('UpdateLeaveRequestCommandHandler (T3: edição de pedido de licença)', () => {
  let leaveRequestRepository: LeaveRequestRepository;
  let doesLeaveRequestBelongToUser: DoesLeaveRequestBelongToUser;
  let handler: UpdateLeaveRequestCommandHandler;

  const owner = mock(User);
  const moderator = mock(User);

  // Pedido original: licença paga de segunda (04/03/2030) a quarta (06/03/2030).
  const createLeaveRequest = (): LeaveRequest => {
    const leaveRequest = new LeaveRequest(
      instance(owner),
      Type.PAID,
      '2030-03-04',
      true,
      '2030-03-06',
      true,
      'Férias de março'
    );
    (leaveRequest as any).id = ID;

    return leaveRequest;
  };

  // Correção pedida pelo dono: estende até quinta (07/03) e termina ao meio-dia.
  const command = new UpdateLeaveRequestCommand(
    ID,
    Type.PAID,
    '2030-03-04',
    true,
    '2030-03-07',
    false,
    instance(owner),
    'Férias de março (corrigido)'
  );

  beforeEach(() => {
    leaveRequestRepository = mock(LeaveRequestRepository);
    doesLeaveRequestBelongToUser = mock(DoesLeaveRequestBelongToUser);

    handler = new UpdateLeaveRequestCommandHandler(
      instance(leaveRequestRepository),
      instance(doesLeaveRequestBelongToUser)
    );
  });

  it('U1: pedido inexistente lança LeaveRequestNotFoundException e não salva nada', async () => {
    when(leaveRequestRepository.findOneById(ID)).thenResolve(undefined);

    await expect(handler.execute(command)).rejects.toBeInstanceOf(
      LeaveRequestNotFoundException
    );

    verify(
      doesLeaveRequestBelongToUser.isSatisfiedBy(anything(), anything())
    ).never();
    verify(leaveRequestRepository.save(anything())).never();
  });

  it('U2: quem não é dono do pedido não consegue editá-lo', async () => {
    const leaveRequest = createLeaveRequest();
    when(leaveRequestRepository.findOneById(ID)).thenResolve(leaveRequest);
    when(
      doesLeaveRequestBelongToUser.isSatisfiedBy(leaveRequest, anything())
    ).thenReturn(false);

    await expect(handler.execute(command)).rejects.toBeInstanceOf(
      LeaveRequestCantBeUpdatedException
    );

    verify(leaveRequestRepository.save(anything())).never();
    expect(leaveRequest.getEndDate()).toBe('2030-03-06');
  });

  it('U3: o dono edita um pedido PENDENTE, que é atualizado e salvo', async () => {
    const leaveRequest = createLeaveRequest();
    when(leaveRequestRepository.findOneById(ID)).thenResolve(leaveRequest);
    when(
      doesLeaveRequestBelongToUser.isSatisfiedBy(leaveRequest, anything())
    ).thenReturn(true);

    const id = await handler.execute(command);

    expect(id).toBe(ID);
    verify(leaveRequestRepository.save(leaveRequest)).once();
    expect(leaveRequest.getStatus()).toBe(Status.PENDING);
    expect(leaveRequest.getStartDate()).toBe('2030-03-04');
    expect(leaveRequest.getEndDate()).toBe('2030-03-07');
    expect(leaveRequest.isEndsAllDay()).toBe(false);
    expect(leaveRequest.getComment()).toBe('Férias de março (corrigido)');
  });

  describe('DEFEITO-01: o handler aceita editar pedidos que já foram moderados', () => {
    it('U4: pedido ACEITO não pode mais ser editado (as licenças já foram geradas no calendário)', async () => {
      const leaveRequest = createLeaveRequest();
      leaveRequest.accept(instance(moderator), '2030-02-01T10:00:00.000Z');
      when(leaveRequestRepository.findOneById(ID)).thenResolve(leaveRequest);
      when(
        doesLeaveRequestBelongToUser.isSatisfiedBy(leaveRequest, anything())
      ).thenReturn(true);

      await expect(handler.execute(command)).rejects.toBeInstanceOf(
        LeaveRequestCantBeUpdatedException
      );
      verify(leaveRequestRepository.save(anything())).never();
    });

    it('U5: pedido RECUSADO não pode mais ser editado', async () => {
      const leaveRequest = createLeaveRequest();
      leaveRequest.refuse(instance(moderator), '2030-02-01T10:00:00.000Z');
      when(leaveRequestRepository.findOneById(ID)).thenResolve(leaveRequest);
      when(
        doesLeaveRequestBelongToUser.isSatisfiedBy(leaveRequest, anything())
      ).thenReturn(true);

      await expect(handler.execute(command)).rejects.toBeInstanceOf(
        LeaveRequestCantBeUpdatedException
      );
      verify(leaveRequestRepository.save(anything())).never();
    });
  });
});
