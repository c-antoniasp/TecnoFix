using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;

namespace TecnoFix.Services
{
    // ORD-004: actualizar el estado de una orden de reparación.
    public class OrderStatusService : IOrderStatusService
    {
        private const string orderNotFoundMessage =
            "La orden de reparación no existe";
        private const string requiredCommentMessage =
            "Debe ingresar un comentario del avance";
        private const string invalidStatusMessage =
            "El estado ingresado no es válido";
        private const string invalidTransitionMessage =
            "La transición de estado no es válida";
        private const string deliveredOrderMessage =
            "La orden ya fue entregada y no puede modificarse";
        private const string missingClientEmailMessage =
            "El cliente no tiene un correo electrónico registrado";

        private readonly IRepairOrderRepository _repairOrderRepository;
        private readonly IOrderNotificationService _notificationService;

        public OrderStatusService(
            IRepairOrderRepository repairOrderRepository,
            IOrderNotificationService notificationService)
        {
            _repairOrderRepository = repairOrderRepository;
            _notificationService = notificationService;
        }

        // Listado de todas las órdenes con los estados a los que puede avanzar
        // el técnico según el estado actual.
        public async Task<List<OrderStatusListItemDTO>> getOrders()
        {
            var orders = await _repairOrderRepository.findAllWithEquipmentType();
            var clients = await _repairOrderRepository.findUsersByIds(orders.Select(order => order.clientId));

            return orders.Select(order => new OrderStatusListItemDTO
            {
                orderId = order.id,
                orderNumber = order.id,
                clientId = order.clientId,
                clientName = clients.TryGetValue(order.clientId, out var client) ? client.name : string.Empty,
                equipmentType = order.equipmentType?.name ?? string.Empty,
                brandModel = order.brandModel,
                status = order.status.ToString(),
                receivedAt = order.receivedAt,
                allowedNextStatuses = OrderStatusTransitions
                    .allowedNextStatuses(order.status)
                    .Select(status => status.ToString())
                    .ToList()
            }).ToList();
        }

        // Bitácora de la orden, desde el evento más reciente al más antiguo.
        public async Task<List<OrderLogResponseDTO>> getOrderLogs(int orderId)
        {
            var order = await _repairOrderRepository.findById(orderId);

            if (order is null)
                throw new BusinessException(orderNotFoundMessage, 404);

            var logs = await _repairOrderRepository.findLogsByOrderId(orderId);
            var responsibleNames = await findResponsibleNames(logs);

            return logs.Select(log => new OrderLogResponseDTO
            {
                logId = log.id,
                orderId = log.orderId,
                userId = log.responsibleUserId,
                responsibleName = responsibleNames[log.responsibleUserId],
                status = log.loggedStatus.ToString(),
                comment = log.comment,
                createdAt = log.loggedAt
            }).ToList();
        }

        public async Task<OrderStatusUpdateResponseDTO> updateStatus(
            int orderId,
            UpdateOrderStatusRequestDTO request,
            Guid technicianUserId)
        {
            if (request is null || string.IsNullOrWhiteSpace(request.status))
                throw new BusinessException(invalidStatusMessage);

            if (!Enum.TryParse(request.status.Trim(), ignoreCase: true, out OrderStatus newStatus) ||
                !Enum.IsDefined(newStatus))
            {
                throw new BusinessException(invalidStatusMessage);
            }

            string comment = request.comment?.Trim() ?? string.Empty;

            if (comment.Length == 0)
                throw new BusinessException(requiredCommentMessage);

            var order = await _repairOrderRepository.findById(orderId);

            if (order is null)
                throw new BusinessException(orderNotFoundMessage, 404);

            if (order.status == OrderStatus.DELIVERED)
                throw new BusinessException(deliveredOrderMessage);

            if (!OrderStatusTransitions.isAllowed(order.status, newStatus))
                throw new BusinessException(invalidTransitionMessage);

            // Para avisar al cliente se valida su correo antes de guardar el cambio.
            User? client = null;

            if (newStatus == OrderStatus.READY_FOR_PICKUP)
            {
                var clients = await _repairOrderRepository.findUsersByIds(new[] { order.clientId });

                if (!clients.TryGetValue(order.clientId, out client) ||
                    string.IsNullOrWhiteSpace(client.email))
                {
                    throw new BusinessException(missingClientEmailMessage);
                }
            }

            order.status = newStatus;

            _repairOrderRepository.addOrderLog(new OrderLog
            {
                id = Guid.NewGuid(),
                orderId = order.id,
                responsibleUserId = technicianUserId,
                loggedStatus = newStatus,
                comment = comment,
                loggedAt = DateTime.UtcNow
            });

            await _repairOrderRepository.saveChanges();

            var response = new OrderStatusUpdateResponseDTO
            {
                message = "Estado de la orden actualizado exitosamente.",
                status = newStatus.ToString()
            };

            if (client is not null)
                await notifyReadyForPickup(order, client, response);

            return response;
        }

        // Nombre de cada responsable de la bitácora; si el usuario ya no existe se
        // muestra un texto genérico en vez de su id.
        private async Task<Dictionary<Guid, string>> findResponsibleNames(IReadOnlyCollection<OrderLog> logs)
        {
            var users = await _repairOrderRepository.findUsersByIds(logs.Select(log => log.responsibleUserId));

            return logs
                .Select(log => log.responsibleUserId)
                .Distinct()
                .ToDictionary(
                    id => id,
                    id => users.TryGetValue(id, out var user) ? user.name : "Usuario no disponible");
        }

        private async Task notifyReadyForPickup(
            RepairOrder order,
            User client,
            OrderStatusUpdateResponseDTO response)
        {
            var logs = await _repairOrderRepository.findLogsByOrderId(order.id);
            var responsibleNames = await findResponsibleNames(logs);

            NotificationResult notification = await _notificationService
                .sendReadyForPickup(order, client, logs, responsibleNames);

            response.clientNotified = notification.clientNotified;
            response.notificationChannel = notification.channel;
            response.notificationDetail = notification.detail;
            response.pdfFileName = notification.pdfFileName;
        }
    }
}
