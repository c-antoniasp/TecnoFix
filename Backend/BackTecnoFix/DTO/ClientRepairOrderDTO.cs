namespace TecnoFix.DTO;

public record RepairOrderBudgetDTO(string? technicalDiagnosis, decimal laborCost, decimal partsCost, decimal totalCost);

public record ClientRepairOrderDTO(
    RepairOrderSummaryDTO order, RepairOrderBudgetDTO? budget,
    bool canDecideBudget, bool availableForPickup, DateTime? decisionDate);

public record ClientRepairOrderTrackingDTO(
    ClientRepairOrderDTO detail, string? serialNumber, string? accessories,
    IReadOnlyList<RepairOrderHistoryEntryDTO> history);

public record RepairOrderHistoryEntryDTO(Guid id, string status, DateTime loggedAt);

public record BudgetDecisionRequestDTO(bool? approved);

public record BudgetDecisionResponseDTO(
    string status, DateTime decisionDate, bool availableForPickup, string message);
