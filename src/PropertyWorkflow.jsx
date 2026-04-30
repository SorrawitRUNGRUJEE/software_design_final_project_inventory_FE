/**
 * PropertyWorkflow.jsx
 *
 * DATA FLOW OVERVIEW
 * ------------------
 * Each property travels through four steps tracked by a `status` field:
 *   "incoming"  → Step 1 Inspection list
 *   "passed"    → Step 2 Details list   (inspection all-Passed)
 *   "detailed"  → Step 3 Deal list      (details form saved)
 *   "deal"      → Step 4 Submit list    (deal form saved)
 *   "submitted" → removed from all lists
 *   "failed"    → removed from all lists (any inspection item Not Passed)
 *
 * Each step reads `properties` filtered by its status and writes back
 * into the same array via `setProperties`, updating the relevant slice
 * (`inspection`, `details`, `deal`) on the shared property object.
 *
 * Top-level property shape:
 *   { propertyId, propertyName, address, status, inspection, details, deal }
 *
 * NOTE: `details.propertyName` (Step 2 form field) is a separate, nested field
 * that happens to share the name — it is NOT the same as the top-level `propertyName`.
 */

import { useState, useEffect } from "react";
import api from "./api";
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
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutlined";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";

// ─── Inspection checklist definition ────────────────────────────────────────
const CHECKLIST = [
  {
    group: "Structure",
    key: "structure",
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

const EMPTY_DETAILS = {
  propertyName: "", // nested form field — distinct from top-level propertyName
  unitNumber: "",
  address: "",
  propertyType: "",
  purchasePrice: "",
  targetPrice: "",
  condition: "",
  squareFootage: "",
  roomCount: "",
};

// const EMPTY_DEAL = { propertyName: "", agreedPrice: "" };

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
function InspectionModal({ property, open, onClose, onConfirm }) {
  const [answers, setAnswers] = useState(
    property.inspection ?? { ...EMPTY_INSPECTION },
  );

  const allAnswered = CHECKLIST.every((g) =>
    g.items.every((i) => answers[i.key] !== ""),
  );
  const allPassed = CHECKLIST.every((g) =>
    g.items.every((i) => answers[i.key] === "passed"),
  );

  const handleChange = (key, value) =>
    setAnswers((prev) => ({ ...prev, [key]: value }));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="h6" fontWeight={700} sx={{ color: "#1565c0" }}>
          Inspection — {property.propertyName}
        </Typography>
        <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
          {property.address}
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
        {!allPassed && allAnswered && (
          <Alert severity="warning" sx={{ mt: 1 }}>
            Some items did not pass — this property will be removed from the
            queue.
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!allAnswered}
          color={allPassed ? "success" : "error"}
          onClick={() => onConfirm(answers, allPassed)}
        >
          {allPassed ? "Confirm (Passed)" : "Confirm (Not Passed)"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Step 2: Details Modal ───────────────────────────────────────────────────
function DetailsModal({ property, open, onClose, onSave }) {
  const [form, setForm] = useState(property.details ?? { ...EMPTY_DETAILS });

  const allFilled = Object.values(form).every((v) => v.trim() !== "");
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

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Property Details — {property.propertyName}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="subtitle2" fontWeight={700} sx={{ mt: 1, mb: 1 }}>
          Basic Identification
        </Typography>
        <Grid container spacing={2}>
          {field("Property Name", "propertyName")}
          {field("Unit Number", "unitNumber")}
          {field("Full Address", "address")}
          {field("Property Type", "propertyType")}
        </Grid>

        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Sale Preparation
        </Typography>
        <Grid container spacing={2}>
          {field("Original Purchase Price (THB)", "purchasePrice", "number")}
          {field("Target Selling Price (THB)", "targetPrice", "number")}
          {field("Property Condition", "condition")}
        </Grid>

        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Current Inventory Details
        </Typography>
        <Grid container spacing={2}>
          {field("Total Square Footage (sq.m.)", "squareFootage", "number")}
          {field("Room Count", "roomCount", "number")}
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!allFilled}
          onClick={() => onSave(form)}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Step 3: Deal Modal ──────────────────────────────────────────────────────
function DealModal({ property, open, onClose, onSave }) {
  const [form, setForm] = useState(
    property.deal ?? {
      propertyName: property.details?.propertyName ?? "", // pre-fill from step 2
      agreedPrice: "",
    },
  );

  const allFilled =
    form.propertyName.trim() !== "" && form.agreedPrice.trim() !== "";
  const set = (key) => (e) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Price Negotiation — {property.propertyName}</DialogTitle>
      <DialogContent dividers>
        <TextField
          fullWidth
          size="small"
          label="Property Name"
          value={form.propertyName}
          onChange={set("propertyName")}
          sx={{ mb: 2 }}
        />
        <TextField
          fullWidth
          size="small"
          label="Agreed Price (THB)"
          value={form.agreedPrice}
          onChange={set("agreedPrice")}
          type="number"
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!allFilled}
          onClick={() => onSave(form)}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Step 4: Summary Modal ───────────────────────────────────────────────────
function SummaryModal({ property, open, onClose, onSubmit, submitting }) {
  const d = property.details ?? {};
  const deal = property.deal ?? {};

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

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Summary — {property.propertyName}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Basic Identification
        </Typography>
        {row("Property Name", d.propertyName)}
        {row("Unit Number", d.unitNumber)}
        {row("Address", d.address)}
        {row("Property Type", d.propertyType)}

        <Divider sx={{ my: 1.5 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Sale Preparation
        </Typography>
        {row("Purchase Price (THB)", d.purchasePrice)}
        {row("Target Selling Price (THB)", d.targetPrice)}
        {row("Property Condition", d.condition)}

        <Divider sx={{ my: 1.5 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Current Inventory
        </Typography>
        {row("Square Footage", d.squareFootage)}
        {row("Room Count", d.roomCount)}

        <Divider sx={{ my: 1.5 }} />
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Deal
        </Typography>
        {row("Agreed Name", deal.propertyName)}
        {row("Agreed Price (THB)", deal.agreedPrice)}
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

const APP_NAME = import.meta.env.VITE_APP_NAME || "Property Workflow";

// ─── Main Component ──────────────────────────────────────────────────────────
export default function PropertyWorkflow() {
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null); // { propertyId, step }
  const [submitting, setSubmitting] = useState(false);
  const [snack, setSnack] = useState({
    open: false,
    msg: "",
    severity: "success",
  });

  const notify = (msg, severity = "success") =>
    setSnack({ open: true, msg, severity });
  const closeSnack = () => setSnack((s) => ({ ...s, open: false }));

  // Step 1 load — real endpoint: GET /api/incoming-properties
  useEffect(() => {
    const load = async () => {
      try {
        // Uncomment to use real API:
        // const res = await api.get("/api/incoming-properties");
        // setProperties(res.data.map(p => ({ ...p, status: "incoming", inspection: null, details: null, deal: null })));

        // Mock data — remove when real API is ready
        console.log(
          `[mock] GET ${api.defaults.baseURL}/api/incoming-properties`,
        );
        await new Promise((r) => setTimeout(r, 600));
        setProperties([
          {
            propertyId: 1,
            propertyName: "Detached House — Sukhumvit 77",
            address: "77/3 Sukhumvit Rd, Phra Khanong, Bangkok",
            status: "incoming",
            inspection: null,
            details: null,
            deal: null,
          },
          {
            propertyId: 2,
            propertyName: "Condo — Lat Phrao 101",
            address: "101 Lat Phrao Rd, Khlong Chan, Bang Kapi, Bangkok",
            status: "incoming",
            inspection: null,
            details: null,
            deal: null,
          },
          {
            propertyId: 3,
            propertyName: "Townhouse — Ram Inthra",
            address: "45/2 Ram Inthra Rd, Tha Raeng, Bang Khen, Bangkok",
            status: "incoming",
            inspection: null,
            details: null,
            deal: null,
          },
        ]);
      } catch {
        notify("Failed to load properties", "error");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  // Patch a single property by propertyId
  const update = (propertyId, patch) =>
    setProperties((prev) =>
      prev.map((p) => (p.propertyId === propertyId ? { ...p, ...patch } : p)),
    );

  const open = (propertyId, step) => setSelected({ propertyId, step });
  const close = () => setSelected(null);

  const prop = (propertyId) =>
    properties.find((p) => p.propertyId === propertyId);

  // Step 1 confirm
  const handleInspectionConfirm = (answers, passed) => {
    const { propertyId } = selected;
    if (passed) {
      update(propertyId, { inspection: answers, status: "passed" });
      notify(`${prop(propertyId).propertyName} — Passed inspection ✓`);
    } else {
      update(propertyId, { inspection: answers, status: "failed" });
      notify(
        `${prop(propertyId).propertyName} — Failed inspection, removed from queue`,
        "warning",
      );
    }
    close();
  };

  // Step 2 save
  const handleDetailsSave = (form) => {
    const { propertyId } = selected;
    update(propertyId, { details: form, status: "detailed" });
    notify(`${prop(propertyId).propertyName} — Details saved`);
    close();
  };

  // Step 3 save
  const handleDealSave = (form) => {
    const { propertyId } = selected;
    update(propertyId, { deal: form, status: "deal" });
    notify(`${prop(propertyId).propertyName} — Deal saved`);
    close();
  };

  // Step 4 submit — real endpoint: POST /api/properties/submit
  const handleSubmit = async () => {
    const { propertyId } = selected;
    const p = prop(propertyId);
    setSubmitting(true);
    try {
      // Uncomment to use real API:
      // await api.post("/api/properties/submit", { propertyId: p.propertyId, details: p.details, deal: p.deal });
      await new Promise((r) => setTimeout(r, 1000)); // mock network delay
      console.log(`[mock] POST ${api.defaults.baseURL}/api/properties/submit`, {
        propertyId: p.propertyId,
        details: p.details,
        deal: p.deal,
      });
      update(propertyId, { status: "submitted" });
      notify(`${p.propertyName} — Submitted successfully ✓`);
      close();
    } catch {
      notify("Submission failed, please try again", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const byStatus = (status) => properties.filter((p) => p.status === status);
  const selectedProp = selected ? prop(selected.propertyId) : null;

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", mt: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 720, mx: "auto", p: 3 }}>
      <Typography variant="h5" fontWeight={700} sx={{ mb: 3 }}>
        {APP_NAME}
      </Typography>

      {/* ── STEP 1: INSPECTION ─────────────────────────────────────────── */}
      <SectionCard
        title="Step 1 — Inspection"
        count={byStatus("incoming").length}
        color="#1565c0"
      >
        <List dense disablePadding>
          {byStatus("incoming").length === 0 && (
            <EmptyRow label="No properties pending inspection" />
          )}
          {byStatus("incoming").map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => open(p.propertyId, 1)}>
                <ListItemText
                  primary={p.propertyName}
                  secondary={p.address}
                  primaryTypographyProps={{ fontWeight: 600 }}
                />
                <AddIcon fontSize="medium" color="action" />
              </ListItemButton>
            </Box>
          ))}
        </List>
      </SectionCard>

      {/* ── STEP 2: DETAILS ────────────────────────────────────────────── */}
      <SectionCard
        title="Step 2 — Property Details"
        count={byStatus("passed").length}
        color="#2e7d32"
      >
        <List dense disablePadding>
          {byStatus("passed").length === 0 && (
            <EmptyRow label="No properties pending data entry" />
          )}
          {byStatus("passed").map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => open(p.propertyId, 2)}>
                <ListItemText
                  primary={p.propertyName}
                  secondary={p.address}
                  primaryTypographyProps={{ fontWeight: 600 }}
                />
                <Chip
                  label="Passed"
                  size="small"
                  color="success"
                  variant="outlined"
                />
              </ListItemButton>
            </Box>
          ))}
        </List>
      </SectionCard>

      {/* ── STEP 3: DEAL ───────────────────────────────────────────────── */}
      <SectionCard
        title="Step 3 — Price Negotiation"
        count={byStatus("detailed").length}
        color="#e65100"
      >
        <List dense disablePadding>
          {byStatus("detailed").length === 0 && (
            <EmptyRow label="No properties pending negotiation" />
          )}
          {byStatus("detailed").map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => open(p.propertyId, 3)}>
                <ListItemText
                  primary={p.propertyName}
                  secondary={p.details?.propertyType || p.address}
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

      {/* ── STEP 4: SUBMIT ─────────────────────────────────────────────── */}
      <SectionCard
        title="Step 4 — Finalize & Submit"
        count={byStatus("deal").length}
        color="#6a1b9a"
      >
        <List dense disablePadding>
          {byStatus("deal").length === 0 && (
            <EmptyRow label="No properties ready to submit" />
          )}
          {byStatus("deal").map((p, i) => (
            <Box key={p.propertyId}>
              {i > 0 && <Divider />}
              <ListItemButton onClick={() => open(p.propertyId, 4)}>
                <ListItemText
                  primary={p.propertyName}
                  secondary={`Agreed Price: THB ${p.deal?.agreedPrice}`}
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
      {selectedProp && selected.step === 1 && (
        <InspectionModal
          key={selectedProp.propertyId}
          property={selectedProp}
          open={true}
          onClose={close}
          onConfirm={handleInspectionConfirm}
        />
      )}
      {selectedProp && selected.step === 2 && (
        <DetailsModal
          key={selectedProp.propertyId}
          property={selectedProp}
          open={true}
          onClose={close}
          onSave={handleDetailsSave}
        />
      )}
      {selectedProp && selected.step === 3 && (
        <DealModal
          key={selectedProp.propertyId}
          property={selectedProp}
          open={true}
          onClose={close}
          onSave={handleDealSave}
        />
      )}
      {selectedProp && selected.step === 4 && (
        <SummaryModal
          property={selectedProp}
          open={true}
          onClose={close}
          onSubmit={handleSubmit}
          submitting={submitting}
        />
      )}

      {/* ── SNACKBAR ───────────────────────────────────────────────────── */}
      <Snackbar
        open={snack.open}
        autoHideDuration={3500}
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
