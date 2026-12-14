import { useCallback, useState } from "react";
import TecnoFixLogin from "./components/TecnoFixLogin";
import TecnoFixProfile from "./components/TecnoFixProfile";
import { TecnoFixRegister } from "./components/TecnoFixRegister";
import TecnoFixRegisterTechnician from "./components/TecnoFixRegisterTechnician";
import TecnoFixEquipmentTypes from "./components/TecnoFixEquipmentTypes";
import TecnoFixRegisterOrder from "./components/TecnoFixRegisterOrder";
import TecnoFixDiagnosisPage from "./components/TecnoFixDiagnosisPage";
import TecnoFixClientOrders from "./components/TecnoFixClientOrders";
import TecnoFixStatistics from "./components/TecnoFixStatistics";
import TecnoFixDeliveryPage from "./components/TecnoFixDeliveryPage";
import TecnoFixOrderStatusPage from "./components/TecnoFixOrderStatusPage";
import { logout as apiLogout } from "./Api/auth";
import { ApiError } from "./Api/client";
import { decideBudget, getClientOrderTracking, getClientOrders } from "./Api/repairOrders";
import { registerTechnician } from "./Api/technician";

const ROLE_LABELS = {
  ADMIN: "Administrador",
  TECHNICIAN: "Técnico",
  CLIENT: "Cliente",
};

// Pantalla con la que parte cada rol al iniciar sesión (y a la que lleva «Inicio»).
const HOME_VIEWS = {
  ADMIN: "statistics",
  TECHNICIAN: "registerOrder",
  CLIENT: "clientOrders",
};

// Vistas que puede abrir cada rol, además de «Mis datos» (profile).
const ROLE_VIEWS = {
  ADMIN: ["registerOrder", "deliveries", "statistics", "registerTechnician", "equipmentTypes", "profile"],
  TECHNICIAN: ["registerOrder", "diagnosis", "orderStatus", "deliveries", "profile"],
  CLIENT: ["clientOrders", "profile"],
};

function App() {
  // El token ya no se guarda en localStorage: vive en una cookie HttpOnly
  // que pone el backend, así que aquí solo recordamos los datos del usuario
  // mientras dura la pestaña (igual que en el proyecto de la Ayudantía).
  const [user, setUser] = useState(null);
  const [authView, setAuthView] = useState("login"); // "login" | "register"
  const [view, setView] = useState("home");
  const [loginNotice, setLoginNotice] = useState(null);
  const [techRegError, setTechRegError] = useState(null);
  const [techRegSuccess, setTechRegSuccess] = useState(null);
  const [registeredEmail, setRegisteredEmail] = useState("");

  const handleNavigate = (section) => {
    setTechRegError(null);
    setTechRegSuccess(null);
    if (section === "Mis datos") setView("profile");
    else if (section === "Técnicos") setView("registerTechnician");
    else if (section === "Tipos de equipo") setView("equipmentTypes");
    else if (section === "Órdenes") setView(user?.role === "CLIENT" ? "clientOrders" : "registerOrder");
    else if (section === "Diagnóstico") setView("diagnosis");
    else if (section === "Estadísticas") setView("statistics");
    else if (section === "Entregas") setView("deliveries");
    else if (section === "Estado de órdenes") setView("orderStatus");
    else setView("home");
  };

  const handleLogout = async () => {
    try {
      await apiLogout();
    } catch {
      // Si falla el logout en el backend, igual cerramos la sesión en el front.
    }
    setUser(null);
    setAuthView("login");
    setView("home");
    setLoginNotice(null);
  };

  // El endpoint elimina la cookie al cambiar la contraseña; sincronizamos la UI.
  const handleRequireLogin = useCallback((message, type) => {
    setLoginNotice({ message, type });
    setUser(null);
    setAuthView("login");
    setView("home");
  }, []);

  const handleSessionExpired = useCallback((message) => {
    handleRequireLogin(message, "error");
  }, [handleRequireLogin]);

  // Tras registrarse, el cliente vuelve al login para entrar con la contraseña
  // temporal que recibió por correo (USU-002).
  const handleRegisterSuccess = (email) => {
    setRegisteredEmail(email);
    setLoginNotice({
      message: "Registro exitoso. Revise su correo e inicie sesión con la contraseña temporal que le enviamos.",
      type: "success",
    });
    setAuthView("login");
  };

  if (user === null) {
    if (authView === "register") {
      return (
        <TecnoFixRegister
          onBackToLogin={() => setAuthView("login")}
          onRegisterSuccess={handleRegisterSuccess}
        />
      );
    }
    return (
      <TecnoFixLogin
        key={registeredEmail}
        initialEmail={registeredEmail}
        notice={loginNotice}
        onLoginSuccess={(authenticatedUser) => {
          setLoginNotice(null);
          setUser(authenticatedUser);
        }}
        onNavigateToRegister={() => {
          setLoginNotice(null);
          setAuthView("register");
        }}
      />
    );
  }

  // Registro de técnicos: solo el administrador (el backend exige rol ADMIN).
  const handleRegisterTechnician = async (name, email, specialty) => {
    try {
      const data = await registerTechnician({ name, email, specialty });
      setTechRegSuccess(data.message);
      setTechRegError(null);
      // Muestra el mensaje de éxito y vuelve al panel.
      setTimeout(() => handleNavigate("Inicio"), 1500);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleRequireLogin("Su sesión expiró. Inicie sesión nuevamente.", "error");
        return;
      }
      setTechRegError(err instanceof Error ? err.message : "No se pudo conectar con el servidor");
      setTechRegSuccess(null);
    }
  };

  const role = ROLE_LABELS[user.role];
  // «home» es la pantalla de inicio del rol; una vista que el rol no tiene también lleva ahí.
  const currentView = view !== "home" && ROLE_VIEWS[user.role].includes(view) ? view : HOME_VIEWS[user.role];

  if (currentView === "registerTechnician" && user.role === "ADMIN") {
    return (
      <TecnoFixRegisterTechnician
        onSubmit={handleRegisterTechnician}
        error={techRegError}
        successMessage={techRegSuccess}
        onBack={() => handleNavigate("Inicio")}
      />
    );
  }

  if (currentView === "equipmentTypes" && user.role === "ADMIN") {
    return (
      <TecnoFixEquipmentTypes
        userName={user.name}
        role={role}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={(message) => handleRequireLogin(message, "error")}
      />
    );
  }

  // Registro de órdenes (ORD-001): técnicos y administradores.
  if (currentView === "registerOrder" && (user.role === "ADMIN" || user.role === "TECHNICIAN")) {
    return (
      <TecnoFixRegisterOrder
        userName={user.name}
        role={role}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={(message) => handleRequireLogin(message, "error")}
      />
    );
  }

  // Diagnóstico y presupuesto (ORD-002): solo técnicos.
  if (currentView === "diagnosis" && user.role === "TECHNICIAN") {
    return (
      <TecnoFixDiagnosisPage
        userName={user.name}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={(message) => handleRequireLogin(message, "error")}
      />
    );
  }

  // Estadísticas de órdenes (ADM-002): solo administradores.
  if (currentView === "statistics" && user.role === "ADMIN") {
    return (
      <TecnoFixStatistics
        userName={user.name}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  if (currentView === "clientOrders" && user.role === "CLIENT") {
    return (
      <TecnoFixClientOrders
        userName={user.name}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={handleSessionExpired}
        onLoadOrders={getClientOrders}
        onLoadTracking={getClientOrderTracking}
        onDecideBudget={decideBudget}
      />
    );
  }

  // Actualizar estado de la orden (ORD-004): solo técnicos.
  if (currentView === "orderStatus" && user.role === "TECHNICIAN") {
    return (
      <TecnoFixOrderStatusPage
        userName={user.name}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={(message) => handleRequireLogin(message, "error")}
      />
    );
  }

  // Entrega de equipos (ORD-006): técnicos y administradores.
  if (currentView === "deliveries" && (user.role === "ADMIN" || user.role === "TECHNICIAN")) {
    return (
      <TecnoFixDeliveryPage
        userName={user.name}
        role={role}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSessionExpired={(message) => handleRequireLogin(message, "error")}
      />
    );
  }

  // La única vista restante es «Mis datos», común a todos los roles.
  return (
    <TecnoFixProfile
      user={user}
      role={role}
      onNavigate={handleNavigate}
      onLogout={handleLogout}
      onPasswordChanged={(message) => handleRequireLogin(message, "success")}
      onSessionExpired={(message) => handleRequireLogin(message, "error")}
    />
  );
}

export default App;
