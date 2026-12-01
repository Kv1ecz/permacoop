/**
 * T3 de Verificação e Validação (PUCRS): testes de INTEGRAÇÃO da jornada
 * "pedir, corrigir e ter aprovado um pedido de licença".
 *
 * O projeto original não tem nenhum teste de integração: os 90 arquivos .spec.ts
 * trocam todos os repositórios por mocks (ts-mockito). Aqui as peças reais
 * trabalham juntas:
 *   handlers da aplicação + especificações do domínio + repositórios TypeORM
 *   + PostgreSQL 12 (docker compose, banco permacoop_integration).
 * Só os efeitos externos são dublês: notificação no Mattermost (commandBus),
 * barramento de eventos, tradutor e ConfigService.
 *
 * Datas usadas (março de 2030, sem feriado francês):
 *   seg 04 | ter 05 | qua 06 | qui 07 | sex 08 | sáb 09 | dom 10 | seg 11 | ter 12
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from 'src/datasource';
import { Customer } from 'src/Domain/Customer/Customer.entity';
import { Event } from 'src/Domain/FairCalendar/Event.entity';
import { Leave } from 'src/Domain/HumanResource/Leave/Leave.entity';
import {
  LeaveRequest,
  Status,
  Type
} from 'src/Domain/HumanResource/Leave/LeaveRequest.entity';
import { MealTicketRemoval } from 'src/Domain/HumanResource/MealTicket/MealTicketRemoval.entity';
import { InterestRate } from 'src/Domain/HumanResource/Savings/InterestRate.entity';
import { UserSavingsRecord } from 'src/Domain/HumanResource/Savings/UserSavingsRecord.entity';
import { User } from 'src/Domain/HumanResource/User/User.entity';
import { UserAdministrative } from 'src/Domain/HumanResource/User/UserAdministrative.entity';
import { Notification } from 'src/Domain/Notification/Notification.entity';
import { Project } from 'src/Domain/Project/Project.entity';
import { Session } from 'src/Domain/Session/Session.entity';
import { Cooperative } from 'src/Domain/Settings/Cooperative.entity';
import { Task } from 'src/Domain/Task/Task.entity';
import { DateUtilsAdapter } from 'src/Infrastructure/Adapter/DateUtilsAdapter';
import { LeaveRequestRepository } from 'src/Infrastructure/HumanResource/Leave/Repository/LeaveRequestRepository';
import { LeaveRepository } from 'src/Infrastructure/HumanResource/Leave/Repository/LeaveRepository';
import { CooperativeRepository } from 'src/Infrastructure/Settings/Repository/CooperativeRepository';
import { UserRepository } from 'src/Infrastructure/HumanResource/User/Repository/UserRepository';
import { DoesLeaveRequestExistForPeriod } from 'src/Domain/HumanResource/Leave/Specification/DoesLeaveRequestExistForPeriod';
import { DoesLeaveExistForPeriod } from 'src/Domain/FairCalendar/Specification/DoesLeaveExistForPeriod';
import { IsMenstrualLeaveMonthlyQuotaExceeded } from 'src/Domain/HumanResource/Leave/Specification/IsMenstrualLeaveMonthlyQuotaExceeded';
import { CanLeaveRequestBeModerated } from 'src/Domain/HumanResource/Leave/Specification/CanLeaveRequestBeModerated';
import { DoesLeaveRequestBelongToUser } from 'src/Domain/HumanResource/Leave/Specification/DoesLeaveRequestBelongToUser';
import { LeaveRequestToLeavesConverter } from 'src/Domain/HumanResource/Leave/Converter/LeaveRequestToLeavesConverter';
import { CreateLeaveRequestCommandHandler } from 'src/Application/HumanResource/Leave/Command/CreateLeaveRequestCommandHandler';
import { CreateLeaveRequestCommand } from 'src/Application/HumanResource/Leave/Command/CreateLeaveRequestCommand';
import { AcceptLeaveRequestCommandHandler } from 'src/Application/HumanResource/Leave/Command/AcceptLeaveRequestCommandHandler';
import { AcceptLeaveRequestCommand } from 'src/Application/HumanResource/Leave/Command/AcceptLeaveRequestCommand';
import { UpdateLeaveRequestCommandHandler } from 'src/Application/HumanResource/Leave/Command/UpdateLeaveRequestCommandHandler';
import { UpdateLeaveRequestCommand } from 'src/Application/HumanResource/Leave/Command/UpdateLeaveRequestCommand';
import { AcceptedLeaveRequestEvent } from 'src/Application/HumanResource/Leave/Event/AcceptedLeaveRequestEvent';
import { LeaveRequestAlreadyExistForThisPeriodException } from 'src/Domain/HumanResource/Leave/Exception/LeaveRequestAlreadyExistForThisPeriodException';
import { LeaveRequestCantBeModeratedException } from 'src/Domain/HumanResource/Leave/Exception/LeaveRequestCantBeModeratedException';
import { LeaveRequestCantBeUpdatedException } from 'src/Domain/HumanResource/Leave/Exception/LeaveRequestCantBeUpdatedException';
import { EventsOrLeavesAlreadyExistForThisPeriodException } from 'src/Domain/FairCalendar/Exception/EventsOrLeavesAlreadyExistForThisPeriodException';

const DAY_DURATION = 420; // minutos, valor da cooperativa criado pela migration

describe('Integração: pedido de licença com PostgreSQL real', () => {
  let dataSource: DataSource;
  let leaveRequestRepository: LeaveRequestRepository;
  let leaveRepository: LeaveRepository;
  let converter: LeaveRequestToLeavesConverter;
  let createHandler: CreateLeaveRequestCommandHandler;
  let acceptHandler: AcceptLeaveRequestCommandHandler;
  let updateHandler: UpdateLeaveRequestCommandHandler;
  let publishedEvents: AcceptedLeaveRequestEvent[];
  let john: User; // cooperador que pede a licença
  let jane: User; // cooperadora que modera

  beforeAll(async () => {
    dataSource = new DataSource({
      ...dataSourceOptions,
      database: process.env.DATABASE_NAME || 'permacoop_integration',
      entities: [
        Customer,
        Event,
        Leave,
        LeaveRequest,
        MealTicketRemoval,
        InterestRate,
        UserSavingsRecord,
        User,
        UserAdministrative,
        Notification,
        Project,
        Session,
        Cooperative,
        Task
      ],
      migrations: [],
      logging: false
    } as any);
    await dataSource.initialize();

    const dateUtils = new DateUtilsAdapter();
    const userRepository = new UserRepository(dataSource.getRepository(User));
    leaveRequestRepository = new LeaveRequestRepository(
      dataSource.getRepository(LeaveRequest),
      dateUtils
    );
    leaveRepository = new LeaveRepository(
      dataSource.getRepository(Leave),
      dateUtils
    );
    converter = new LeaveRequestToLeavesConverter(
      leaveRepository,
      new CooperativeRepository(dataSource.getRepository(Cooperative)),
      dateUtils
    );

    // Dublês só para os efeitos externos.
    const commandBus = { execute: jest.fn() };
    const eventBus = {
      publish: (event: AcceptedLeaveRequestEvent) =>
        publishedEvents.push(event)
    };
    const translator = { translate: () => 'mensagem' };
    const configService = { get: () => 'http://localhost:3000' };

    createHandler = new CreateLeaveRequestCommandHandler(
      leaveRequestRepository,
      commandBus as any,
      eventBus as any,
      new DoesLeaveRequestExistForPeriod(leaveRequestRepository),
      new DoesLeaveExistForPeriod(leaveRepository),
      new IsMenstrualLeaveMonthlyQuotaExceeded(
        leaveRequestRepository,
        dateUtils
      ),
      translator as any,
      configService as any,
      dateUtils
    );
    acceptHandler = new AcceptLeaveRequestCommandHandler(
      leaveRequestRepository,
      eventBus as any,
      dateUtils,
      new CanLeaveRequestBeModerated(),
      new DoesLeaveExistForPeriod(leaveRepository),
      commandBus as any,
      translator as any
    );
    updateHandler = new UpdateLeaveRequestCommandHandler(
      leaveRequestRepository,
      new DoesLeaveRequestBelongToUser()
    );

    john = await userRepository.findOneByEmail('john@doe.com');
    jane = await userRepository.findOneByEmail('jane@smith.com');
  });

  beforeEach(async () => {
    publishedEvents = [];
    // Cada teste começa sem pedidos nem licenças (o seed só cria usuários).
    await dataSource.query('DELETE FROM "leave"');
    await dataSource.query('DELETE FROM "leave_request"');
  });

  afterAll(async () => {
    await dataSource.query('DELETE FROM "leave"');
    await dataSource.query('DELETE FROM "leave_request"');
    await dataSource.destroy();
  });

  // ---------- auxiliares ----------
  const createRequest = (
    user: User,
    startDate: string,
    endDate: string,
    options: { startsAllDay?: boolean; endsAllDay?: boolean } = {}
  ): Promise<string> =>
    createHandler.execute(
      new CreateLeaveRequestCommand(
        user,
        Type.PAID,
        startDate,
        options.startsAllDay ?? true,
        endDate,
        options.endsAllDay ?? true,
        'pedido de teste'
      )
    );

  const insertRequest = async (
    user: User,
    startDate: string,
    endDate: string,
    status: Status = Status.PENDING
  ): Promise<LeaveRequest> => {
    const leaveRequest = new LeaveRequest(
      user,
      Type.PAID,
      startDate,
      true,
      endDate,
      true
    );
    if (status === Status.REFUSED) {
      leaveRequest.refuse(jane, '2030-02-01T10:00:00.000Z');
    }
    return leaveRequestRepository.save(leaveRequest);
  };

  const countRequests = async (user: User): Promise<number> =>
    Number(
      (
        await dataSource.query(
          'SELECT count(*) AS n FROM "leave_request" WHERE "userId" = $1',
          [user.getId()]
        )
      )[0].n
    );

  /** O LeaveRepository.save() não devolve a Promise (é "fire and forget"),
   *  então esperamos as linhas aparecerem no banco. */
  const waitForLeaves = async (
    expected: number
  ): Promise<{ date: string; time: number }[]> => {
    let rows: { date: string; time: number }[] = [];
    for (let i = 0; i < 40; i++) {
      rows = await dataSource.query(
        `SELECT to_char("date", 'YYYY-MM-DD') AS date, "time" FROM "leave" ORDER BY "date"`
      );
      if (rows.length >= expected) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return rows;
  };

  // ======================================================================
  // I1: repositório. Detecção de sobreposição de períodos
  // (classes de equivalência + valores-limite contra SQL real)
  // Pedido existente do John: PENDENTE de 04/03 a 08/03.
  // ======================================================================
  describe('I1: LeaveRequestRepository.findExistingLeaveRequestsByUserAndPeriod', () => {
    const cases: [string, string, string, boolean][] = [
      ['I1a limite final: novo período começa no último dia (08/03 a 12/03)', '2030-03-08', '2030-03-12', true],
      ['I1b limite inicial: novo período termina no primeiro dia (01/03 a 04/03)', '2030-03-01', '2030-03-04', true],
      ['I1c período que envolve o existente (01/03 a 15/03)', '2030-03-01', '2030-03-15', true],
      ['I1d logo depois, sem sobrepor (09/03 a 12/03)', '2030-03-09', '2030-03-12', false],
      ['I1e logo antes, sem sobrepor (01/03 a 03/03)', '2030-03-01', '2030-03-03', false],
      ['I1f DEFEITO-02: período contido no existente (05/03 a 06/03)', '2030-03-05', '2030-03-06', true]
    ];

    it.each(cases)('%s', async (_, startDate, endDate, shouldFind) => {
      await insertRequest(john, '2030-03-04', '2030-03-08');

      const found = await leaveRequestRepository.findExistingLeaveRequestsByUserAndPeriod(
        john,
        startDate,
        endDate
      );

      if (shouldFind) {
        expect(found).toBeInstanceOf(LeaveRequest);
      } else {
        expect(found).toBeFalsy();
      }
    });

    it('I1g pedido RECUSADO não bloqueia o período', async () => {
      await insertRequest(john, '2030-03-04', '2030-03-08', Status.REFUSED);

      const found = await leaveRequestRepository.findExistingLeaveRequestsByUserAndPeriod(
        john,
        '2030-03-04',
        '2030-03-08'
      );

      expect(found).toBeFalsy();
    });

    it('I1h pedido de OUTRA pessoa não bloqueia o período', async () => {
      await insertRequest(jane, '2030-03-04', '2030-03-08');

      const found = await leaveRequestRepository.findExistingLeaveRequestsByUserAndPeriod(
        john,
        '2030-03-04',
        '2030-03-08'
      );

      expect(found).toBeFalsy();
    });
  });

  // ======================================================================
  // I2: criação. Handler + especificações + repositório + banco
  // ======================================================================
  describe('I2: criação do pedido (CreateLeaveRequestCommandHandler)', () => {
    it('I2a cria o pedido como PENDENTE e grava no banco', async () => {
      const id = await createRequest(john, '2030-03-04', '2030-03-08');

      const saved = await leaveRequestRepository.findOneById(id);
      expect(saved.getStatus()).toBe(Status.PENDING);
      expect(saved.getUser().getId()).toBe(john.getId());
      expect(publishedEvents).toHaveLength(0); // licença paga não é aprovada automaticamente
    });

    it('I2b recusa um segundo pedido que encosta no último dia do primeiro', async () => {
      await createRequest(john, '2030-03-04', '2030-03-08');

      await expect(
        createRequest(john, '2030-03-08', '2030-03-12')
      ).rejects.toBeInstanceOf(LeaveRequestAlreadyExistForThisPeriodException);
      expect(await countRequests(john)).toBe(1);
    });

    it('I2c DEFEITO-02: recusa um segundo pedido contido no primeiro', async () => {
      await createRequest(john, '2030-03-04', '2030-03-08');

      await expect(
        createRequest(john, '2030-03-05', '2030-03-06')
      ).rejects.toBeInstanceOf(LeaveRequestAlreadyExistForThisPeriodException);
      expect(await countRequests(john)).toBe(1);
    });
  });

  // ======================================================================
  // I3: moderação. Aprovação gera as licenças (dias úteis) no calendário
  // ======================================================================
  describe('I3: aprovação do pedido (AcceptLeaveRequestCommandHandler + conversor)', () => {
    it('I3a Jane aprova e são geradas licenças só nos dias úteis, com meio dia no fim', async () => {
      // sexta 08/03 (dia inteiro) até terça 12/03 (termina ao meio-dia)
      const id = await createRequest(john, '2030-03-08', '2030-03-12', {
        endsAllDay: false
      });

      await acceptHandler.execute(
        new AcceptLeaveRequestCommand(jane, id, 'Bom descanso!')
      );

      const saved = await leaveRequestRepository.findOneById(id);
      expect(saved.getStatus()).toBe(Status.ACCEPTED);
      expect(saved.getModerator().getId()).toBe(jane.getId());
      expect(saved.getModerationComment()).toBe('Bom descanso!');
      expect(publishedEvents).toHaveLength(1);

      // o listener AcceptedLeaveRequestEventListener chama o conversor
      await converter.convert(publishedEvents[0].leaveRequest);
      const leaves = await waitForLeaves(3);

      expect(leaves).toEqual([
        { date: '2030-03-08', time: DAY_DURATION },
        { date: '2030-03-11', time: DAY_DURATION }, // sábado e domingo ficam de fora
        { date: '2030-03-12', time: DAY_DURATION / 2 }
      ]);
    });

    it('I3b o próprio John não pode aprovar o pedido dele', async () => {
      const id = await createRequest(john, '2030-03-04', '2030-03-08');

      await expect(
        acceptHandler.execute(new AcceptLeaveRequestCommand(john, id))
      ).rejects.toBeInstanceOf(LeaveRequestCantBeModeratedException);

      const saved = await leaveRequestRepository.findOneById(id);
      expect(saved.getStatus()).toBe(Status.PENDING);
    });

    it('I3c um pedido já aprovado não pode ser moderado de novo', async () => {
      const id = await createRequest(john, '2030-03-04', '2030-03-08');
      await acceptHandler.execute(new AcceptLeaveRequestCommand(jane, id));

      await expect(
        acceptHandler.execute(new AcceptLeaveRequestCommand(jane, id))
      ).rejects.toBeInstanceOf(LeaveRequestCantBeModeratedException);
    });

    it('I3d não aprova um pedido cujo período já tem licença gerada', async () => {
      const first = await createRequest(john, '2030-03-04', '2030-03-08');
      await acceptHandler.execute(new AcceptLeaveRequestCommand(jane, first));
      await converter.convert(publishedEvents[0].leaveRequest);
      await waitForLeaves(5);

      // Grava direto no banco um pedido pendente sobreposto (como se tivesse
      // escapado da validação, ver DEFEITO-02) para testar a última barreira.
      const second = await insertRequest(john, '2030-03-06', '2030-03-07');

      await expect(
        acceptHandler.execute(
          new AcceptLeaveRequestCommand(jane, second.getId())
        )
      ).rejects.toBeInstanceOf(EventsOrLeavesAlreadyExistForThisPeriodException);
    });
  });

  // ======================================================================
  // I4: edição. UpdateLeaveRequestCommandHandler com o banco real
  // ======================================================================
  describe('I4: edição do pedido (UpdateLeaveRequestCommandHandler)', () => {
    const update = (id: string, user: User, startDate: string, endDate: string) =>
      updateHandler.execute(
        new UpdateLeaveRequestCommand(
          id,
          Type.PAID,
          startDate,
          true,
          endDate,
          true,
          user,
          'corrigido'
        )
      );

    it('I4a o dono corrige um pedido PENDENTE e a mudança fica gravada', async () => {
      const id = await createRequest(john, '2030-03-04', '2030-03-06');

      await update(id, john, '2030-03-04', '2030-03-08');

      const saved = await leaveRequestRepository.findOneById(id);
      expect(new Date(saved.getEndDate()).toISOString()).toBe(
        '2030-03-08T00:00:00.000Z'
      );
      expect(saved.getComment()).toBe('corrigido');
      expect(saved.getStatus()).toBe(Status.PENDING);
    });

    it('I4b outra pessoa não consegue editar o pedido', async () => {
      const id = await createRequest(john, '2030-03-04', '2030-03-06');

      await expect(
        update(id, jane, '2030-03-04', '2030-03-08')
      ).rejects.toBeInstanceOf(LeaveRequestCantBeUpdatedException);
    });

    it('I4c DEFEITO-01: pedido já APROVADO não pode ter as datas trocadas (licenças ficariam órfãs)', async () => {
      const id = await createRequest(john, '2030-03-04', '2030-03-08');
      await acceptHandler.execute(new AcceptLeaveRequestCommand(jane, id));
      await converter.convert(publishedEvents[0].leaveRequest);
      await waitForLeaves(5);

      await expect(
        update(id, john, '2030-03-18', '2030-03-19')
      ).rejects.toBeInstanceOf(LeaveRequestCantBeUpdatedException);

      // O pedido e as licenças precisam continuar coerentes.
      const saved = await leaveRequestRepository.findOneById(id);
      expect(new Date(saved.getStartDate()).toISOString()).toBe(
        '2030-03-04T00:00:00.000Z'
      );
    });

    it('I4d DEFEITO-03: a edição precisa revalidar a sobreposição com outros pedidos', async () => {
      await createRequest(john, '2030-03-04', '2030-03-08');
      const second = await createRequest(john, '2030-03-18', '2030-03-20');

      await expect(
        update(second, john, '2030-03-06', '2030-03-12')
      ).rejects.toBeInstanceOf(LeaveRequestAlreadyExistForThisPeriodException);
    });
  });
});
