import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { MaskInterceptor } from './common/security/mask.interceptor';
import { OrderDeskController } from './modules/admin/order-desk.controller';
import { StaffAdminController, StaffAuthController } from './modules/staff/staff.controller';
import { StaffAuthService } from './modules/staff/staff-auth.service';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { env } from './config/env';
import { AuthGuard } from './common/auth/auth.guard';
import { DatabaseModule } from './database/database.module';
import { AdminController } from './modules/admin/admin.controller';
import { ZonesController } from './modules/admin/zones.controller';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { AppPasswordService } from './modules/auth/app-password.service';
import { CartController } from './modules/cart/cart.controller';
import { HealthController } from './modules/health/health.controller';
import { TestAccountsController } from './modules/health/test-accounts.controller';
import { FeedbackController } from './modules/feedback/feedback.controller';
import { CatalogController } from './modules/catalog/catalog.controller';
import { DispatchProcessor, DispatchService } from './modules/dispatch/dispatch.service';
import { OrdersController } from './modules/orders/orders.controller';
import { OrdersService } from './modules/orders/orders.service';
import { GroupCheckoutController } from './modules/orders/group-checkout.controller';
import { GroupCheckoutService } from './modules/orders/group-checkout.service';
import { OrderHandoverService } from './modules/orders/handover.service';
import { PaymentsController } from './modules/payments/payments.controller';
import { RxExpiryCron } from './modules/prescriptions/expiry.cron';
import { GeminiOcrService } from './modules/prescriptions/gemini-ocr.service';
import { PrescriptionsController } from './modules/prescriptions/prescriptions.controller';
import { RxChatController } from './modules/prescriptions/rx-chat.controller';
import { PhotoChatController } from './modules/photos/photo-chat.controller';
import { BillsController } from './modules/photos/bills.controller';
import { ProductPhotosController } from './modules/photos/product-photos.controller';
import { ProductImportController } from './modules/catalog/product-import.controller';
import { PriceListAiService } from './modules/catalog/price-list-ai';
import { OcrProcessor, PrescriptionsService } from './modules/prescriptions/prescriptions.service';
import { RealtimeGateway } from './modules/realtime/realtime.gateway';
import { RealtimeService } from './modules/realtime/realtime.service';
import { RegistrationController } from './modules/registration/registration.controller';
import { BankService } from './modules/registration/bank';
import { RidersController } from './modules/riders/riders.controller';
import { RidersService } from './modules/riders/riders.service';
import { FilesController } from './modules/storage/files.controller';
import { StorageService } from './modules/storage/storage.service';
import { StoresController } from './modules/stores/stores.controller';
import { VerticalsController } from './modules/verticals/verticals.controller';
import { LedgerService } from './modules/wallet/ledger.service';
import { PayoutsService } from './modules/wallet/payouts.service';
import { WalletController } from './modules/wallet/wallet.controller';
import { RiderMoneyController } from './modules/wallet/rider-money.controller';
import { DeliverySettingsController } from './modules/orders/delivery-settings.controller';
import { BusinessTypesController } from './modules/platform/business-types.controller';
import { BusinessesController } from './modules/platform/businesses.controller';
import { TermsController } from './modules/platform/terms.controller';
import { BookingsController } from './modules/platform/bookings.controller';
import { BookingsService } from './modules/platform/bookings.service';
import { ExternalController, WebhookService } from './modules/platform/external.controller';
import { CommissionController } from './modules/backoffice/commission.controller';
import { LedgersController } from './modules/backoffice/ledgers.controller';
import { TicketsController } from './modules/backoffice/tickets.controller';
import { ExportsController } from './modules/backoffice/exports.controller';
import { IntegrationsController } from './modules/backoffice/integrations.controller';
import { OutboxService } from './modules/backoffice/outbox.service';

/**
 * Modular monolith: one deployable, clear module boundaries. Split out (e.g. OCR worker,
 * dispatch) into separate processes later by running the same image with only the
 * BullMQ processors enabled.
 */
@Module({
  imports: [
    DatabaseModule,
    ScheduleModule.forRoot(),
    JwtModule.register({ global: true, secret: env.JWT_SECRET }),
    BullModule.forRoot({ connection: { url: env.REDIS_URL } }),
    BullModule.registerQueue({ name: 'ocr' }, { name: 'dispatch' }),
  ],
  controllers: [
    HealthController, AuthController, VerticalsController, StoresController, CatalogController, CartController,
    OrdersController, GroupCheckoutController, PrescriptionsController, RxChatController, PhotoChatController, BillsController, ProductPhotosController, ProductImportController, RidersController, WalletController, RiderMoneyController, DeliverySettingsController, PaymentsController, AdminController, ZonesController, FilesController,
    RegistrationController, StaffAuthController, StaffAdminController, OrderDeskController, FeedbackController,
    BusinessTypesController, BusinessesController, TermsController, BookingsController, ExternalController,
    CommissionController, LedgersController, TicketsController, ExportsController, IntegrationsController,
    TestAccountsController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: MaskInterceptor },
    StaffAuthService,
    AuthService, AppPasswordService, RealtimeService, RealtimeGateway, StorageService,
    OrdersService, GroupCheckoutService, OrderHandoverService, LedgerService, PayoutsService,
    DispatchService, DispatchProcessor, RidersService,
    GeminiOcrService, PriceListAiService, PrescriptionsService, OcrProcessor, RxExpiryCron,
    BookingsService, WebhookService, OutboxService, BankService,
  ],
})
export class AppModule {}
