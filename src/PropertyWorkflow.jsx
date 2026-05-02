/**
 * PropertyWorkflow.jsx
 *
 * INTEGRATION OVERVIEW
 * --------------------
 * This component is the FE for the inventory-catalog-service backend
 * (https://inventory-catalog-service.onrender.com). It drives a 4-step
 * acquisition workflow.
 *
 * Each card pulls its rows from a dedicated BE list endpoint:
 *
 *   Step 1  Inspection         GET  /api/v1/properties/surveyed       (status SURVEYED)
 *   Step 2  Property Details   GET  /api/v1/properties/bought         (status BOUGHT)
 *   Step 3  Price Negotiation  GET  /api/v1/properties/registered     (status REGISTERED)
 *   Step 4  Finalize & Submit  GET  /api/v1/properties/price-settled  (status PRICE_SETTLED)
 *
 * Each modal submits to a dedicated BE write endpoint:
 *
 *   Step 1  POST /api/v1/properties/{id}/examination    (status -> EXAMINED)
 *   Step 2  POST /api/v1/properties                     (status -> REGISTERED)
 *   Step 3  PUT  /api/v1/properties/{id}/price          (status -> PRICE_SETTLED)
 *   Step 4  POST /api/v1/properties/{id}/finalize       (status -> AVAILABLE)
 *
 * After any successful action we re-fetch all four lists. The BE is the
 * source of truth — local state only mirrors what's currently on disk.
 *
 * NOTE: between Step 1 and Step 2 the property's status is EXAMINED, which
 * doesn't appear in any card. That's intentional: it only appears in Step 2
 * once the Payment team publishes payment.propertybought.completed (BOUGHT).
 */

import { useState, useEffect, useCallback } from "react";
import api, { extractErrorMessage } from "./api";
import {
  Box,
  Typography,
  Paper,
  List,
  ListItem,
  ListItemText,
  ListItemButton,
  Divider,
  Chip,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Radio,
  RadioGroup,
  FormControlLabel,
  FormControl,
  FormLabel,
  Snackbar,
  Alert,
  Grid,
  CircularProgress,
  IconButton,
  Tooltip,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";

// ─── App-level config ───────────────────────────────────────────────────────
const APP_NAME = import.meta.env.VITE_APP_NAME || "Inventory Workflow";
const STAFF_ID = import.meta.env.VITE_STAFF_ID || "inventory-staff";

// ─── Inspection checklist definition ────────────────────────────────────────
// Each top-level group maps to a single boolean field on the BE
// (structurePassed, waterAndRoofPassed, electricityPassed, generalConditionPassed).
// A group is "passed" only if ALL items inside it answered "passed".
const CHECKLIST = [
  {
    group: "Structure",
    key: "structure",
    bePassedField: "structurePassed",
    items: [
      {
        key: "cracks",
        label:
          "Cracks: Check for diagonal cracks on walls, or cracks on columns and beams.",
      },
      {
        key: "settling",
        label:
          "Settlement: Inspect extensions (e.g., kitchen, garage) for separation cracks pulling away from the main house.",
      },
    ],
  },
  {
    group: "Water & Roof",
    key: "waterRoof",
    bePassedField: "waterAndRoofPassed",
    items: [
      {
        key: "leaks",
        label:
          "Leakage: Look for water stains, swelling, or mold on the ceiling.",
      },
      {
        key: "plumbing",
        label:
          "Functionality: Test the faucets to ensure normal water flow, and flush the toilet to confirm it drains without overflowing.",
      },
    ],
  },
  {
    group: "Electricity",
    key: "electrical",
    bePassedField: "electricityPassed",
    items: [
      {
        key: "lighting",
        label: "Lighting: Test all light switches to confirm every bulb works.",
      },
      {
        key: "wiring",
        label:
          "Wiring/Outlets: Visually inspect that outlets and wires are not aged, cracked, broken, or showing burn marks.",
      },
    ],
  },
  {
    group: "General Condition",
    key: "general",
    bePassedField: "generalConditionPassed",
    items: [
      {
        key: "termites",
        label:
          "Termites: Look for termite mud trails along baseboards or wooden door/window frames.",
      },
      {
        key: "doors",
        label:
          "Doors/Windows: Test opening and closing, and confirm they lock securely.",
      },
    ],
  },
];

const EMPTY_INSPECTION = Object.fromEntries(
  CHECKLIST.flatMap((g) => g.items.map((i) => [i.key, ""])),
);

// FE form field names (left) → BE DTO field names (right).
// Used when POSTing to /api/v1/properties.
const EMPTY_DETAILS = {
  propertyName: "",
  unitNumber: "",
  fullAddress: "",
  propertyType: "",
  originalPurchasePrice: "",
  targetSellingPrice: "",
  propertyCondition: "",
  totalSquareFootage: "",
  roomCount: "",
};

// ─── Shared helpers ──────────────────────────────────────────────────────────
function SectionCard({ title, count, color, children }) {
  return (
    <Paper elevation={2} sx={{ mb: 3, borderRadius: 2, overflow: "hidden" }}>
      <Box
        sx={{
          px: 2,
          py: 1.5,
          bgcolor: color,
          display: "flex",
          alignItems: "center",
          gap: 1,
        }}
      >
        <Typography variant="subtitle1" fontWeight={700} color="white">
          {title}
        </Typography>
        <Chip
          label={count}
          size="small"
          sx={{
            bgcolor: "rgba(255,255,255,0.3)",
            color: "white",
            fontWeight: 700,
          }}
        />
      </Box>
      {children}
    </Paper>
  );
}

function EmptyRow({ label }) {
  return (
    <ListItem>
      <ListItemText
        primary={
          <Typography color="text.secondary" fontSize={14}>
            {label}
          </Typography>
        }
      />
    </ListItem>
  );
}

// ─── Step 1: Inspection Modal ────────────────────────────────────────────────
function InspectionModal({ property, open, onClose, onConfirm, submitting }) {
  const [answers, setAnswers] = useState({ ...EMPTY_INSPECTION });
  const [remarks, setRemarks] = useState("");

  const allAnswered = CHECKLIST.every((g) =>
    g.items.every((i) => answers[i.key] !== ""),
  );
  const allPassed = CHECKLIST.every((g) =>
    g.items.every((i) => answers[i.key] === "passed"),
  );

  const handleChange = (key, value) =>
    setAnswers((prev) => ({ ...prev, [key]: value }));

  // Build the BE payload: 4 group-level booleans derived from 8 item answers.
  const buildPayload = () => {
    const payload = {
      inspectedBy: STAFF_ID,
      remarks: remarks.trim() || undefined,
    };
    for (const group of CHECKLIST) {
      payload[group.bePassedField] = group.items.every(
        (item) => answers[item.key] === "passed",
      );
    }
    return payload;
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="h6" fontWeight={700} sx={{ color: "#1565c0" }}>
          Inspection — {property.propertyName || property.propertyId}
        </Typography>
        <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
          {property.fullAddress || "—"}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        {CHECKLIST.map((group) => (
          <Box key={group.key} sx={{ mb: 3 }}>
            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
              {group.group}
            </Typography>
            {group.items.map((item) => (
              <FormControl key={item.key} sx={{ mb: 1, width: "100%" }}>
                <FormLabel sx={{ fontSize: 13, color: "text.primary" }}>
                  {item.label}
                </FormLabel>
                <RadioGroup
                  row
                  value={answers[item.key]}
                  onChange={(e) => handleChange(item.key, e.target.value)}
                >
                  <FormControlLabel
                    value="passed"
                    control={<Radio color="success" size="small" />}
                    label="Passed"
                  />
                  <FormControlLabel
                    value="notPassed"
                    control={<Radio color="error" size="small" />}
                    label="Not Passed"
                  />
                </RadioGroup>
              </FormControl>
            ))}
            <Divider />
          </Box>
        ))}

        <TextField
          fullWidth
          size="small"
          label="Remarks (optional)"
          multiline
          minRows={2}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          sx={{ mt: 1 }}
        />

        {!allPassed && allAnswered && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Some items did not pass. The result will still be saved and reported
            to the CEO team for review.
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={!allAnswered || submitting}
          color={allPassed ? "success" : "error"}
          onClick={() => onConfirm(buildPayload(), allPassed)}
          startIcon={submitting ? <CircularProgress size={16} /> : null}
        >
          {submitting
            ? "Submitting..."
            : allPassed
              ? "Confirm (Passed)"
              : "Confirm (Not Passed)"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Step 2: Details Modal ───────────────────────────────────────────────────
function DetailsModal({ property, open, onClose, onSave, submitting }) {
  // Pre-fill with anything the BE already knows about this property
  // (CEO survey may have provided propertyName, fullAddress, propertyType).
  const [form, setForm] = useState({
    ...EMPTY_DETAILS,
    propertyName: property.propertyName ?? "",
    fullAddress: property.fullAddress ?? "",
    propertyType: property.propertyType ?? "",
    // BE may have a purchasePrice from Payment — pre-fill the original purchase price field.
    originalPurchasePrice: property.purchasePrice
      ? String(property.purchasePrice)
      : "",
  });

  // unitNumber is optional on BE; everything else is required.
  const requiredKeys = Object.keys(EMPTY_DETAILS).filter(
    (k) => k !== "unitNumber",
  );
  const allFilled = requiredKeys.every((k) => String(form[k]).trim() !== "");

  const set = (key) => (e) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const field = (label, key, type = "text") => (
    <Grid item xs={12} sm={6}>
      <TextField
        fullWidth
        size="small"
        label={label}
        value={form[key]}
        onChange={set(key)}
        type={type}
      />
    </Grid>
  );

  // Build the BE payload: numeric fields as numbers, IDs as-is.
  const buildPayload = () => ({
    propertyId: property.propertyId,
    propertyName: form.propertyName.trim(),
    unitNumber: form.unitNumber.trim() || undefined,
    fullAddress: form.fullAddress.trim(),
    propertyType: form.propertyType.trim(),
    originalPurchasePrice: Number(form.originalPurchasePrice),
    targetSellingPrice: Number(form.targetSellingPrice),
    propertyCondition: form.propertyCondition.trim(),
    totalSquareFootage: Number(form.totalSquareFootage),
    roomCount: Number(form.roomCount),
    registeredBy: STAFF_ID,
  });

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        Property Details — {property.propertyName || property.propertyId}
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="subtitle2" fontWeight={700} sx={{ mt: 1, mb: 1 }}>
          Basic Identification
        </Typography>
        <Grid container spacing={2}>
          {field("Property Name", "propertyName")}
          {field("Unit Number (optional)", "unitNumber")}
          {field("Full Address", "fullAddress")}
          {field("Property Type", "propertyType")}
        </Grid>

        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Sale Preparation
        </Typography>
        <Grid container spacing={2}>
          {field(
            "Original Purchase Price (THB)",
            "originalPurchasePrice",
            "number",
          )}
          {field("Target Selling Price (THB)", "targetSellingPrice", "number")}
          {field("Property Condition", "propertyCondition")}
        </Grid>

        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Current Inventory Details
        </Typography>
        <Grid container spacing={2}>
          {field(
            "Total Square Footage (sq.m.)",
            "totalSquareFootage",
            "number",
          )}
          {field("Room Count", "roomCount", "number")}
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={!allFilled || submitting}
          onClick={() => onSave(buildPayload())}
          startIcon={submitting ? <CircularProgress size={16} /> : null}
        >
          {submitting ? "Saving..." : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Step 3: Price Negotiation Modal ─────────────────────────────────────────
function PriceModal({ property, open, onClose, onSave, submitting }) {
  const [agreedPrice, setAgreedPrice] = useState("");
  const [currency, setCurrency] = useState("THB");

  const valid = String(agreedPrice).trim() !== "" && Number(agreedPrice) > 0;

  const buildPayload = () => ({
    agreedPrice: Number(agreedPrice),
    currency: currency.trim() || "THB",
    settledBy: STAFF_ID,
  });

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        Price Negotiation — {property.propertyName || property.propertyId}
      </DialogTitle>
      <DialogContent dividers>
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            mb: 1.5,
            color: "text.secondary",
          }}
        >
          <Typography variant="body2">Target selling price</Typography>
          <Typography variant="body2" fontWeight={600}>
            {property.targetSellingPrice
              ? `THB ${Number(property.targetSellingPrice).toLocaleString()}`
              : "—"}
          </Typography>
        </Box>

        <TextField
          fullWidth
          size="small"
          label="Agreed Price (THB)"
          value={agreedPrice}
          onChange={(e) => setAgreedPrice(e.target.value)}
          type="number"
          autoFocus
          sx={{ mb: 2 }}
        />
        <TextField
          fullWidth
          size="small"
          label="Currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={!valid || submitting}
          onClick={() => onSave(buildPayload())}
          startIcon={submitting ? <CircularProgress size={16} /> : null}
        >
          {submitting ? "Saving..." : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Step 4: Finalize & Submit Modal ─────────────────────────────────────────
function FinalizeModal({ property, open, onClose, onSubmit, submitting }) {
  const row = (label, value) => (
    <Box sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={600}>
        {value || "—"}
      </Typography>
    </Box>
  );

  const formatTHB = (n) =>
    n != null ? `THB ${Number(n).toLocaleString()}` : "—";

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        Finalize — {property.propertyName || property.propertyId}
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Basic Identification
        </Typography>
        {row("Property ID", property.propertyId)}
        {row("Property Name", property.propertyName)}
        {row("Unit Number", property.unitNumber)}
        {row("Address", property.fullAddress)}
        {row("Property Type", property.propertyType)}

        <Divider sx={{ my: 1.5 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Sale Preparation
        </Typography>
        {row(
          "Original Purchase Price",
          formatTHB(property.originalPurchasePrice),
        )}
        {row("Target Selling Price", formatTHB(property.targetSellingPrice))}
        {row("Property Condition", property.propertyCondition)}

        <Divider sx={{ my: 1.5 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Current Inventory
        </Typography>
        {row("Square Footage", property.totalSquareFootage)}
        {row("Room Count", property.roomCount)}

        <Divider sx={{ my: 1.5 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Negotiated Deal
        </Typography>
        {row(
          "Agreed Price",
          property.agreedPrice
            ? `${property.currency || "THB"} ${Number(property.agreedPrice).toLocaleString()}`
            : "—",
        )}

        <Alert severity="info" sx={{ mt: 2 }}>
          Submitting will mark this property as <strong>AVAILABLE</strong> for
          sale and notify the Sales team.
        </Alert>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Close
        </Button>
        <Button
          variant="contained"
          color="success"
          onClick={onSubmit}
          disabled={submitting}
          startIcon={
            submitting ? (
              <CircularProgress size={16} />
            ) : (
              <CheckCircleOutlineIcon />
            )
          }
        >
          {submitting ? "Submitting..." : "Submit"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function PropertyWorkflow() {
  // One state slice per BE list endpoint. The BE is the source of truth;
  // these arrays are just the most recent snapshot.
  const [surveyed, setSurveyed] = useState([]);
  const [bought, setBought] = useState([]);
  const [registered, setRegistered] = useState([]);
  const [priceSettled, setPriceSettled] = useState([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selected, setSelected] = useState(null); // { property, step }
  const [snack, setSnack] = useState({
    open: false,
    msg: "",
    severity: "success",
  });

  const notify = (msg, severity = "success") =>
    setSnack({ open: true, msg, severity });
  const closeSnack = () => setSnack((s) => ({ ...s, open: false }));

  // ─── Load all four lists in parallel ──────────────────────────────────────
  const unwrapAndNormalize = (res) => {
    const data = res?.data;
    const arr = Array.isArray(data)
      ? data
      : Array.isArray(data?.properties)
        ? data.properties
        : [];
    return arr.map((p) => ({
      ...p,
      // BE uses `address`, FE uses `fullAddress` (which matches the POST DTO)
      fullAddress: p.fullAddress ?? p.address ?? null,
    }));
  };

  const refreshAll = useCallback(async () => {
    try {
      const [s, b, r, p] = await Promise.all([
        api.get("/api/v1/properties/surveyed"),
        api.get("/api/v1/properties/bought"),
        api.get("/api/v1/properties/registered"),
        api.get("/api/v1/properties/price-settled"),
      ]);
      setSurveyed(unwrapAndNormalize(s));
      setBought(unwrapAndNormalize(b));
      setRegistered(unwrapAndNormalize(r));
      setPriceSettled(unwrapAndNormalize(p));
    } catch (err) {
      notify(`Failed to load properties: ${extractErrorMessage(err)}`, "error");
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await refreshAll();
      setLoading(false);
    })();
  }, [refreshAll]);

  // ─── Modal open/close ─────────────────────────────────────────────────────
  const openModal = (property, step) => setSelected({ property, step });
  const closeModal = () => {
    if (submitting) return; // don't close mid-request
    setSelected(null);
  };

  // ─── Step 1: submit inspection ────────────────────────────────────────────
  const handleInspectionConfirm = async (payload, allPassed) => {
    const { property } = selected;
    setSubmitting(true);
    try {
      await api.post(
        `/api/v1/properties/${property.propertyId}/examination`,
        payload,
      );
      await refreshAll();
      notify(
        allPassed
          ? `${property.propertyName || property.propertyId} — Inspection passed ✓`
          : `${property.propertyName || property.propertyId} — Inspection recorded (some items not passed)`,
        allPassed ? "success" : "warning",
      );
      setSelected(null);
    } catch (err) {
      notify(`Inspection failed: ${extractErrorMessage(err)}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Step 2: register property details ────────────────────────────────────
  const handleDetailsSave = async (payload) => {
    setSubmitting(true);
    try {
      await api.post("/api/v1/properties", payload);
      await refreshAll();
      notify(`${payload.propertyName} — Registered`);
      setSelected(null);
    } catch (err) {
      notify(`Registration failed: ${extractErrorMessage(err)}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Step 3: settle price ─────────────────────────────────────────────────
  const handlePriceSave = async (payload) => {
    const { property } = selected;
    setSubmitting(true);
    try {
      await api.put(`/api/v1/properties/${property.propertyId}/price`, payload);
      await refreshAll();
      notify(
        `${property.propertyName || property.propertyId} — Price settled at ${payload.currency} ${payload.agreedPrice.toLocaleString()}`,
      );
      setSelected(null);
    } catch (err) {
      notify(`Price settle failed: ${extractErrorMessage(err)}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Step 4: finalize (no body fields except confirmedBy) ─────────────────
  const handleFinalize = async () => {
    const { property } = selected;
    setSubmitting(true);
    try {
      await api.post(`/api/v1/properties/${property.propertyId}/finalize`, {
        confirmedBy: STAFF_ID,
      });
      await refreshAll();
      notify(
        `${property.propertyName || property.propertyId} — Available for sale ✓`,
      );
      setSelected(null);
    } catch (err) {
      notify(`Finalize failed: ${extractErrorMessage(err)}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          mt: 10,
          gap: 2,
        }}
      >
        <CircularProgress />
        <Typography variant="body2" color="text.secondary">
          Loading properties... (Render free tier may take 30-60s on first
          request)
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 720, mx: "auto", p: 3 }}>
      <Box sx={{ display: "flex", alignItems: "center", mb: 3 }}>
        <Typography variant="h5" fontWeight={700} sx={{ flexGrow: 1 }}>
          {APP_NAME}
        </Typography>
        <Tooltip title="Refresh all lists">
          <IconButton onClick={refreshAll} disabled={submitting}>
            <RefreshIcon />
          </IconButton>
        </Tooltip>
      </Box>

      {/* ── STEP 1: INSPECTION (status SURVEYED) ───────────────────────── */}
      <SectionCard
        title="Step 1 — Inspection"
        count={surveyed.length}
        color="#1565c0"
      >
        <List dense disablePadding>
          {surveyed.length === 0 && (
            <EmptyRow label="No properties pending inspection" />
          )}
          {surveyed.map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => openModal(p, 1)}>
                <ListItemText
                  primary={p.propertyName || p.propertyId}
                  secondary={p.fullAddress || "—"}
                  primaryTypographyProps={{ fontWeight: 600 }}
                />
                <AddIcon fontSize="medium" color="action" />
              </ListItemButton>
            </Box>
          ))}
        </List>
      </SectionCard>

      {/* ── STEP 2: DETAILS (status BOUGHT) ────────────────────────────── */}
      <SectionCard
        title="Step 2 — Property Details"
        count={bought.length}
        color="#2e7d32"
      >
        <List dense disablePadding>
          {bought.length === 0 && (
            <EmptyRow label="No purchased properties pending data entry" />
          )}
          {bought.map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => openModal(p, 2)}>
                <ListItemText
                  primary={p.propertyName || p.propertyId}
                  secondary={
                    p.purchasePrice
                      ? `Purchased for THB ${Number(p.purchasePrice).toLocaleString()}`
                      : p.fullAddress || "—"
                  }
                  primaryTypographyProps={{ fontWeight: 600 }}
                />
                <Chip
                  label="Bought"
                  size="small"
                  color="success"
                  variant="outlined"
                />
              </ListItemButton>
            </Box>
          ))}
        </List>
      </SectionCard>

      {/* ── STEP 3: PRICE NEGOTIATION (status REGISTERED) ──────────────── */}
      <SectionCard
        title="Step 3 — Price Negotiation"
        count={registered.length}
        color="#e65100"
      >
        <List dense disablePadding>
          {registered.length === 0 && (
            <EmptyRow label="No properties pending negotiation" />
          )}
          {registered.map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => openModal(p, 3)}>
                <ListItemText
                  primary={p.propertyName || p.propertyId}
                  secondary={
                    p.targetSellingPrice
                      ? `Target: THB ${Number(p.targetSellingPrice).toLocaleString()}`
                      : p.fullAddress || "—"
                  }
                  primaryTypographyProps={{ fontWeight: 600 }}
                />
                <Chip
                  label="Details Filled"
                  size="small"
                  color="warning"
                  variant="outlined"
                />
              </ListItemButton>
            </Box>
          ))}
        </List>
      </SectionCard>

      {/* ── STEP 4: FINALIZE (status PRICE_SETTLED) ────────────────────── */}
      <SectionCard
        title="Step 4 — Finalize & Submit"
        count={priceSettled.length}
        color="#6a1b9a"
      >
        <List dense disablePadding>
          {priceSettled.length === 0 && (
            <EmptyRow label="No properties ready to submit" />
          )}
          {priceSettled.map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => openModal(p, 4)}>
                <ListItemText
                  primary={p.propertyName || p.propertyId}
                  secondary={
                    p.agreedPrice
                      ? `Agreed: ${p.currency || "THB"} ${Number(p.agreedPrice).toLocaleString()}`
                      : "—"
                  }
                  primaryTypographyProps={{ fontWeight: 600 }}
                />
                <Chip
                  label="Ready to Submit"
                  size="small"
                  color="secondary"
                  variant="outlined"
                />
              </ListItemButton>
            </Box>
          ))}
        </List>
      </SectionCard>

      {/* ── MODALS ─────────────────────────────────────────────────────── */}
      {selected?.step === 1 && (
        <InspectionModal
          key={selected.property.propertyId}
          property={selected.property}
          open={true}
          onClose={closeModal}
          onConfirm={handleInspectionConfirm}
          submitting={submitting}
        />
      )}
      {selected?.step === 2 && (
        <DetailsModal
          key={selected.property.propertyId}
          property={selected.property}
          open={true}
          onClose={closeModal}
          onSave={handleDetailsSave}
          submitting={submitting}
        />
      )}
      {selected?.step === 3 && (
        <PriceModal
          key={selected.property.propertyId}
          property={selected.property}
          open={true}
          onClose={closeModal}
          onSave={handlePriceSave}
          submitting={submitting}
        />
      )}
      {selected?.step === 4 && (
        <FinalizeModal
          key={selected.property.propertyId}
          property={selected.property}
          open={true}
          onClose={closeModal}
          onSubmit={handleFinalize}
          submitting={submitting}
        />
      )}

      {/* ── SNACKBAR ───────────────────────────────────────────────────── */}
      <Snackbar
        open={snack.open}
        autoHideDuration={4000}
        onClose={closeSnack}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={closeSnack}
          severity={snack.severity}
          variant="filled"
          sx={{ width: "100%" }}
        >
          {snack.msg}
        </Alert>
      </Snackbar>
    </Box>
  );
}
