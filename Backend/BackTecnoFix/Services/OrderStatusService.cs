using TecnoFix.DTO;
using TecnoFix.Exceptions;
using TecnoFix.Models;
using TecnoFix.Repositories;

namespace TecnoFix.Services
{
    // ORD-004: actualizar el estado de una orden de reparacion.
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
        private const string missingDiagnosisMessage =
            "Debe registrar el diagnóstico y presupuesto antes de actualizar el estado";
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

        // Listado de todas las ordenes con los estados a los que puede avanzar
        // el tecnico segun el estado actual.
        public async Task<List<OrderStatusListItemDTO>> getOrders()
        {
            var orders = await _repairOrderRepository.findAll();

            var clientIds = orders
                .Select(order => order.clientId)
                .Distinct()
                .ToList();

            var contacts = await _repairOrderRepository.findClientContacts(clientIds);

            return orders.Select(order => new OrderStatusListItemDTO
            {
                orderId = order.id,
                orderNumber = order.orderNumber,
                clientId = order.clientId,
                clientName = contacts.TryGetValue(order.clientId, out ClientContact? contact)
                    ? contact.name
                    : string.Empty,
                equipmentType = order.equipmentType,
                brandModel = order.brandModel,
                status = order.status.ToString(),
                receivedAt = order.receivedAt,
                allowedNextStatuses = OrderStatusTransitions
                    .allowedNextStatuses(order.status)
                    .Select(status => status.ToString())
                    .ToList()
            }).ToList();
        }

        // Bitacora de la orden, desde el evento mas reciente al mas antiguo.
        public async Task<List<OrderLogResponseDTO>> getOrderLogs(int orderId)
        {
            var order = await _repairOrderRepository.findById(orderId);

            if (order is null)
                throw new BusinessException(orderNotFoundMessage);

            var logs = await _repairOrderRepository.findLogsByOrderId(orderId);

            var responsibleNames = await _repairOrderRepository.findUserNames(
                logs.Select(log => log.userId).ToList());

            return logs.Select(log => new OrderLogResponseDTO
            {
                logId = log.id,
                orderId = log.orderId,
                userId = log.userId,
                responsibleName = responsibleNames.TryGetValue(log.userId, out string? name)
                    ? name
                    : $"Usuario {log.userId}",
                status = log.status.ToString(),
                comment = log.comment,
                createdAt = log.createdAt
            }).ToList();
        }

        public async Task<OrderStatusUpdateResponseDTO> updateStatus(
            int orderId,
            UpdateOrderStatusRequestDTO request,
            int technicianUserId)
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
                throw new BusinessException(orderNotFoundMessage);

            if (order.status == OrderStatus.DELIVERED)
                throw new BusinessException(deliveredOrderMessage);

            if (!OrderStatusTransitions.isAllowed(order.status, newStatus))
                throw new BusinessException(invalidTransitionMessage);

            // No se puede pasar a "Presupuestada" sin un presupuesto registrado.
            if (newStatus == OrderStatus.QUOTED && order.diagnosis is null)
                throw new BusinessException(missingDiagnosisMessage);

            // Para avisar al cliente se valida antes de guardar el cambio.
            ClientContact? client = null;

            if (newStatus == OrderStatus.READY_FOR_PICKUP)
            {
                var contacts = await _repairOrderRepository.findClientContacts(
                    new List<int> { order.clientId });

                if (!contacts.TryGetValue(order.clientId, out client) ||
                    string.IsNullOrWhiteSpace(client.email))
                {
                    throw new BusinessException(missingClientEmailMessage);
                }
            }

            order.status = newStatus;

            _repairOrderRepository.addOrderLog(new OrderLog
            {
                orderId = order.id,
                userId = technicianUserId,
                status = newStatus,
                comment = comment,
                createdAt = DateTime.Now
            });

            await _repairOrderRepository.saveChanges();

            var response = new OrderStatusUpdateResponseDTO
            {
                message = "Estado de la orden actualizado exitosamente.",
                status = newStatus.ToString()
            };

            if (newStatus == OrderStatus.READY_FOR_PICKUP && client is not null)
            {
                await notifyReadyForPickup(order, client, response);
            }

            return response;
        }

        private async Task notifyReadyForPickup(
            RepairOrder order,
            ClientContact client,
            OrderStatusUpdateResponseDTO response)
        {
            var logs = await _repairOrderRepository.findLogsByOrderId(order.id);

            var responsibleNames = await _repairOrderRepository.findUserNames(
                logs.Select(log => log.userId).ToList());

            NotificationResult notification = await _notificationService
                .sendReadyForPickup(order, client, logs, responsibleNames);

            response.clientNotified = notification.clientNotified;
            response.notificationChannel = notification.channel;
            response.notificationDetail = notification.detail;
            response.pdfFileName = notification.pdfFileName;
        }
    }
}
