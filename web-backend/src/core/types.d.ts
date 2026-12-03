declare namespace Express {
  interface Request {
    requestId: string;
    auth: {
      id: string;
      name: string;
      email: string;
      permissions: string[];
      scope: "ALL" | "ASSIGNED";
      csrfToken: string;
      roles: string[];
      adminLevel: 0 | 1 | 2;
    };
  }
}
